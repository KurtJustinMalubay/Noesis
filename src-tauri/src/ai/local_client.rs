use std::{collections::HashMap, time::Duration};

use futures_util::StreamExt;
use tauri::ipc::Channel;

use crate::{
    error::{AppError, AppResult},
    models::LocalAiResponse,
};

const LOCAL_AI_TIMEOUT: Duration = Duration::from_secs(300);
const MAX_LOCAL_AI_BODY_BYTES: usize = 32 * 1024 * 1024;
const MAX_SSE_FRAME_BYTES: usize = 1024 * 1024;

fn validate_local_ai_url(url: &str) -> AppResult<reqwest::Url> {
    let parsed_url =
        reqwest::Url::parse(url).map_err(|error| AppError::validation(error.to_string()))?;
    if !matches!(parsed_url.scheme(), "http" | "https") {
        return Err(AppError::validation(
            "Local AI endpoint must use HTTP or HTTPS.",
        ));
    }
    Ok(parsed_url)
}

fn add_headers(
    mut request: reqwest::RequestBuilder,
    headers: HashMap<String, String>,
) -> AppResult<reqwest::RequestBuilder> {
    for (name, value) in headers {
        let header_name =
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|error| {
                AppError::validation(format!("Invalid request header name: {error}"))
            })?;
        let header_value =
            reqwest::header::HeaderValue::from_bytes(value.as_bytes()).map_err(|error| {
                AppError::validation(format!("Invalid request header value: {error}"))
            })?;
        request = request.header(header_name, header_value);
    }
    Ok(request)
}

fn find_sse_frame_end(buffer: &[u8]) -> Option<(usize, usize)> {
    for (index, byte) in buffer.iter().enumerate() {
        if *byte == b'\n' && buffer.get(index + 1) == Some(&b'\n') {
            return Some((index, 2));
        }
        if buffer
            .get(index..index + 4)
            .map(|frame| frame == b"\r\n\r\n")
            .unwrap_or(false)
        {
            return Some((index, 4));
        }
    }
    None
}

fn emit_sse_frame(frame: &[u8], channel: &Channel<String>) -> AppResult<()> {
    let text = String::from_utf8_lossy(frame);
    let data = text
        .lines()
        .filter_map(|line| line.strip_prefix("data:"))
        .map(str::trim)
        .collect::<Vec<_>>()
        .join("\n");
    if !data.is_empty() {
        channel.send(data).map_err(|error| {
            AppError::internal(format!("Could not forward local AI stream chunk: {error}"))
        })?;
    }
    Ok(())
}

async fn read_limited_response_body(response: reqwest::Response) -> AppResult<String> {
    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| {
            AppError::network(format!("Could not read the local AI response: {error}"))
        })?;
        if body.len().saturating_add(chunk.len()) > MAX_LOCAL_AI_BODY_BYTES {
            return Err(AppError::validation(
                "Local AI response exceeded the 32 MiB safety limit.",
            ));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&body).into_owned())
}

#[tauri::command]
pub async fn local_ai_request(
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> AppResult<LocalAiResponse> {
    if body
        .as_ref()
        .map(|body| body.len() > MAX_LOCAL_AI_BODY_BYTES)
        .unwrap_or(false)
    {
        return Err(AppError::validation(
            "Local AI request exceeded the 32 MiB safety limit.",
        ));
    }
    let parsed_url = validate_local_ai_url(&url)?;
    let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|error| {
        AppError::validation(format!("Unsupported local AI request method: {error}"))
    })?;
    if method != reqwest::Method::GET
        && method != reqwest::Method::POST
        && method != reqwest::Method::DELETE
    {
        return Err(AppError::validation(
            "Only GET, POST, and DELETE are supported for local AI requests.",
        ));
    }

    let client = reqwest::Client::builder()
        .timeout(LOCAL_AI_TIMEOUT)
        .build()
        .map_err(|error| {
            AppError::network(format!(
                "Could not create the local AI HTTP client: {error}"
            ))
        })?;
    let mut request = add_headers(client.request(method, parsed_url), headers)?;
    if let Some(body) = body {
        request = request.body(body);
    }
    let response = request
        .send()
        .await
        .map_err(|error| AppError::network(format!("Local AI endpoint request failed: {error}")))?;
    let status = response.status();
    let status_text = status.canonical_reason().unwrap_or("").to_string();
    let body = read_limited_response_body(response).await?;

    Ok(LocalAiResponse {
        status: status.as_u16(),
        status_text,
        body,
    })
}

#[tauri::command]
pub async fn local_ai_stream(
    url: String,
    headers: HashMap<String, String>,
    body: String,
    on_event: Channel<String>,
) -> AppResult<LocalAiResponse> {
    if body.len() > MAX_LOCAL_AI_BODY_BYTES {
        return Err(AppError::validation(
            "Local AI request exceeded the 32 MiB safety limit.",
        ));
    }
    let parsed_url = validate_local_ai_url(&url)?;
    let client = reqwest::Client::builder()
        .timeout(LOCAL_AI_TIMEOUT)
        .build()
        .map_err(|error| {
            AppError::network(format!(
                "Could not create the local AI HTTP client: {error}"
            ))
        })?;
    let request = add_headers(client.post(parsed_url).body(body), headers)?;
    let response = request.send().await.map_err(|error| {
        AppError::network(format!("Local AI streaming request failed: {error}"))
    })?;
    let status = response.status();
    let status_text = status.canonical_reason().unwrap_or("").to_string();
    if !status.is_success() {
        let body = read_limited_response_body(response).await?;
        return Ok(LocalAiResponse {
            status: status.as_u16(),
            status_text,
            body,
        });
    }

    let mut response_stream = response.bytes_stream();
    let mut pending = Vec::new();
    let mut complete_body = Vec::new();
    while let Some(chunk) = response_stream.next().await {
        let chunk =
            chunk.map_err(|error| AppError::network(format!("Local AI stream failed: {error}")))?;
        if complete_body.len().saturating_add(chunk.len()) > MAX_LOCAL_AI_BODY_BYTES {
            return Err(AppError::validation(
                "Local AI stream exceeded the 32 MiB safety limit.",
            ));
        }
        pending.extend_from_slice(&chunk);
        complete_body.extend_from_slice(&chunk);
        while let Some((frame_end, delimiter_length)) = find_sse_frame_end(&pending) {
            let frame = pending
                .drain(..frame_end + delimiter_length)
                .collect::<Vec<_>>();
            emit_sse_frame(&frame, &on_event)?;
        }
        if pending.len() > MAX_SSE_FRAME_BYTES {
            return Err(AppError::validation(
                "Local AI stream contained an oversized event frame.",
            ));
        }
    }
    if !pending.is_empty() {
        emit_sse_frame(&pending, &on_event)?;
    }

    Ok(LocalAiResponse {
        status: status.as_u16(),
        status_text,
        body: String::from_utf8_lossy(&complete_body).into_owned(),
    })
}
