use std::{
    fs::{self, File},
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{
    AppHandle, Emitter, Manager,
    http::{HeaderValue, Method, Request, Response, StatusCode, header},
};
use zip::ZipArchive;

const DRAWIO_VERSION: &str = "32.7.10";
const DRAWIO_DOWNLOAD_URL: &str =
    "https://github.com/jgraph/drawio/releases/download/v32.7.10/draw.war";
const DRAWIO_ARCHIVE_SHA256: &str =
    "104ca6c64479a0306b9e0d6c53df1e6f76de287758bd616b1cb0d2c29ae95ac3";
const DRAWIO_ARCHIVE_SIZE: u64 = 54_288_848;
const MAX_DRAWIO_ASSET_SIZE: u64 = 128 * 1024 * 1024;
const DRAWIO_CSP: &str = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' data: blob:; media-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'";

#[cfg(any(target_os = "windows", target_os = "android"))]
const DRAWIO_BASE_URL: &str = "http://drawio.localhost";
#[cfg(not(any(target_os = "windows", target_os = "android")))]
const DRAWIO_BASE_URL: &str = "drawio://localhost";

static DOWNLOAD_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawioRuntimeStatus {
    installed: bool,
    version: &'static str,
    download_size_bytes: u64,
    installed_size_bytes: u64,
    base_url: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DrawioDownloadProgress {
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u8,
}

struct DownloadGuard;

impl DownloadGuard {
    fn acquire() -> Result<Self, String> {
        DOWNLOAD_IN_PROGRESS
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map(|_| Self)
            .map_err(|_| "The Draw.io runtime is already downloading.".to_string())
    }
}

impl Drop for DownloadGuard {
    fn drop(&mut self) {
        DOWNLOAD_IN_PROGRESS.store(false, Ordering::Release);
    }
}

fn drawio_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
    Ok(app_data_dir.join("drawio"))
}

fn drawio_archive_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(drawio_dir(app)?.join("draw.war"))
}

fn archive_has_editor<R: Read + Seek>(archive: &mut ZipArchive<R>) -> Result<bool, String> {
    for required in ["index.html", "js/app.min.js"] {
        match archive.by_name(required) {
            Ok(_) => {}
            Err(zip::result::ZipError::FileNotFound) => return Ok(false),
            Err(error) => return Err(format!("Could not inspect Draw.io runtime: {error}")),
        }
    }
    Ok(true)
}

fn archive_is_ready(path: &Path, version_path: &Path) -> Result<bool, String> {
    if !path.is_file() {
        return Ok(false);
    }
    let version = fs::read_to_string(version_path)
        .map_err(|error| format!("Could not verify Draw.io runtime version: {error}"))?;
    if version.trim() != DRAWIO_VERSION {
        return Ok(false);
    }
    let metadata = fs::metadata(path)
        .map_err(|error| format!("Could not inspect Draw.io runtime: {error}"))?;
    if metadata.len() != DRAWIO_ARCHIVE_SIZE {
        return Ok(false);
    }
    let file =
        File::open(path).map_err(|error| format!("Could not open Draw.io runtime: {error}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|error| format!("Draw.io runtime archive is invalid: {error}"))?;
    archive_has_editor(&mut archive)
}

fn runtime_status(app: &AppHandle) -> Result<DrawioRuntimeStatus, String> {
    let directory = drawio_dir(app)?;
    let path = directory.join("draw.war");
    let version_path = directory.join("version.txt");
    let installed = archive_is_ready(&path, &version_path)?;
    let installed_size_bytes = if installed {
        fs::metadata(path)
            .map_err(|error| format!("Could not inspect Draw.io runtime: {error}"))?
            .len()
    } else {
        0
    };

    Ok(DrawioRuntimeStatus {
        installed,
        version: DRAWIO_VERSION,
        download_size_bytes: DRAWIO_ARCHIVE_SIZE,
        installed_size_bytes,
        base_url: DRAWIO_BASE_URL,
    })
}

#[tauri::command]
pub async fn drawio_runtime_status(app: AppHandle) -> Result<DrawioRuntimeStatus, String> {
    runtime_status(&app)
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file =
        File::open(path).map_err(|error| format!("Could not verify Draw.io download: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0; 64 * 1024];
    loop {
        let count = file
            .read(&mut buffer)
            .map_err(|error| format!("Could not verify Draw.io download: {error}"))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

async fn download_archive(app: &AppHandle, temp_path: &Path) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|error| format!("Could not create Draw.io download client: {error}"))?;
    let response = client
        .get(DRAWIO_DOWNLOAD_URL)
        .send()
        .await
        .map_err(|error| format!("Draw.io download failed: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Draw.io download failed with HTTP {}.",
            response.status()
        ));
    }
    if let Some(size) = response.content_length()
        && size != DRAWIO_ARCHIVE_SIZE
    {
        return Err(format!(
            "Draw.io download size did not match the expected release ({size} bytes)."
        ));
    }

    let mut file = File::create(temp_path)
        .map_err(|error| format!("Could not create Draw.io download file: {error}"))?;
    let mut stream = response.bytes_stream();
    let mut downloaded_bytes = 0u64;
    let mut last_percent = u8::MAX;

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| format!("Draw.io download stream failed: {error}"))?;
        downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);
        if downloaded_bytes > DRAWIO_ARCHIVE_SIZE {
            return Err("Draw.io download exceeded the expected release size.".to_string());
        }
        file.write_all(&chunk)
            .map_err(|error| format!("Could not write Draw.io download: {error}"))?;
        let percent = ((downloaded_bytes.saturating_mul(100)) / DRAWIO_ARCHIVE_SIZE).min(100) as u8;
        if percent != last_percent {
            last_percent = percent;
            let _ = app.emit(
                "drawio://download-progress",
                DrawioDownloadProgress {
                    downloaded_bytes,
                    total_bytes: DRAWIO_ARCHIVE_SIZE,
                    percent,
                },
            );
        }
    }

    file.flush()
        .map_err(|error| format!("Could not flush Draw.io download: {error}"))?;
    file.sync_all()
        .map_err(|error| format!("Could not finalize Draw.io download: {error}"))?;
    drop(file);

    if downloaded_bytes != DRAWIO_ARCHIVE_SIZE {
        return Err(format!(
            "Draw.io download was incomplete ({downloaded_bytes} of {DRAWIO_ARCHIVE_SIZE} bytes)."
        ));
    }
    let digest = sha256_file(temp_path)?;
    if digest != DRAWIO_ARCHIVE_SHA256 {
        return Err("Draw.io download failed its SHA-256 integrity check.".to_string());
    }

    let archive_file = File::open(temp_path)
        .map_err(|error| format!("Could not inspect Draw.io download: {error}"))?;
    let mut archive = ZipArchive::new(archive_file)
        .map_err(|error| format!("Draw.io download is not a valid WAR archive: {error}"))?;
    if !archive_has_editor(&mut archive)? {
        return Err("Draw.io download is missing required editor files.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn drawio_download_runtime(app: AppHandle) -> Result<DrawioRuntimeStatus, String> {
    let _guard = DownloadGuard::acquire()?;
    match runtime_status(&app) {
        Ok(status) if status.installed => return Ok(status),
        Ok(_) => {}
        Err(error) => eprintln!("Replacing unusable Draw.io runtime: {error}"),
    }

    let directory = drawio_dir(&app)?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create Draw.io plugin directory: {error}"))?;
    let archive_path = directory.join("draw.war");
    let temp_path = directory.join("draw.war.part");
    let _ = fs::remove_file(&temp_path);

    if let Err(error) = download_archive(&app, &temp_path).await {
        let _ = fs::remove_file(&temp_path);
        return Err(error);
    }

    let license_path = directory.join("LICENSE");
    if let Err(error) = fs::write(&license_path, include_str!("../assets/drawio/LICENSE")) {
        let _ = fs::remove_file(&temp_path);
        return Err(format!("Could not save Draw.io license: {error}"));
    }

    if archive_path.exists() {
        fs::remove_file(&archive_path)
            .map_err(|error| format!("Could not replace the previous Draw.io runtime: {error}"))?;
    }
    fs::rename(&temp_path, &archive_path)
        .map_err(|error| format!("Could not install Draw.io runtime: {error}"))?;
    fs::write(directory.join("version.txt"), DRAWIO_VERSION)
        .map_err(|error| format!("Could not record Draw.io runtime version: {error}"))?;

    runtime_status(&app)
}

fn decode_asset_path(path: &str) -> Result<String, String> {
    let encoded = path
        .strip_prefix('/')
        .ok_or_else(|| "Draw.io asset path must be absolute.".to_string())?;
    if encoded.is_empty() {
        return Ok("index.html".to_string());
    }

    let bytes = encoded.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err("Draw.io asset path has invalid percent encoding.".to_string());
            }
            let high = hex_value(bytes[index + 1])
                .ok_or_else(|| "Draw.io asset path has invalid percent encoding.".to_string())?;
            let low = hex_value(bytes[index + 2])
                .ok_or_else(|| "Draw.io asset path has invalid percent encoding.".to_string())?;
            decoded.push((high << 4) | low);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }

    let decoded = String::from_utf8(decoded)
        .map_err(|_| "Draw.io asset path is not valid UTF-8.".to_string())?;
    if decoded.contains('\\')
        || decoded
            .split('/')
            .any(|component| component.is_empty() || component == "." || component == "..")
    {
        return Err("Draw.io asset path is invalid.".to_string());
    }
    Ok(decoded)
}

fn hex_value(value: u8) -> Option<u8> {
    match value {
        b'0'..=b'9' => Some(value - b'0'),
        b'a'..=b'f' => Some(value - b'a' + 10),
        b'A'..=b'F' => Some(value - b'A' + 10),
        _ => None,
    }
}

fn read_archive_asset<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    path: &str,
) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(path)
        .map_err(|error| format!("Could not read Draw.io asset '{path}': {error}"))?;
    if entry.is_dir() {
        return Err(format!("Draw.io asset '{path}' is not a file."));
    }
    if entry.size() > MAX_DRAWIO_ASSET_SIZE {
        return Err(format!("Draw.io asset '{path}' is too large to serve."));
    }
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read Draw.io asset '{path}': {error}"))?;
    Ok(bytes)
}

fn content_type(path: &str) -> &'static str {
    match Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "css" => "text/css; charset=utf-8",
        "gif" => "image/gif",
        "htm" | "html" => "text/html; charset=utf-8",
        "ico" => "image/x-icon",
        "jpeg" | "jpg" => "image/jpeg",
        "js" => "application/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "pdf" => "application/pdf",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "txt" => "text/plain; charset=utf-8",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        "wav" => "audio/wav",
        "webm" => "video/webm",
        "webp" => "image/webp",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "xml" => "application/xml; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn response(status: StatusCode, mime_type: &'static str, body: Vec<u8>) -> Response<Vec<u8>> {
    let mut response = Response::new(body);
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(mime_type));
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

fn is_drawio_host(host: Option<&str>) -> bool {
    host.map(|host| {
        host.eq_ignore_ascii_case("localhost") || host.eq_ignore_ascii_case("drawio.localhost")
    })
    .unwrap_or(false)
}

pub fn serve_asset(request: Request<Vec<u8>>, app: &AppHandle) -> Response<Vec<u8>> {
    if request.method() != Method::GET && request.method() != Method::HEAD {
        return response(
            StatusCode::METHOD_NOT_ALLOWED,
            "text/plain; charset=utf-8",
            b"Method not allowed.".to_vec(),
        );
    }
    if !is_drawio_host(request.uri().host()) {
        eprintln!(
            "Draw.io request used an unsupported host: {:?}",
            request.uri().host()
        );
        return response(
            StatusCode::NOT_FOUND,
            "text/plain; charset=utf-8",
            b"Draw.io host not found.".to_vec(),
        );
    }
    let path = match decode_asset_path(request.uri().path()) {
        Ok(path) => path,
        Err(error) => {
            return response(
                StatusCode::BAD_REQUEST,
                "text/plain; charset=utf-8",
                error.into_bytes(),
            );
        }
    };
    let archive_path = match drawio_archive_path(app) {
        Ok(path) => path,
        Err(error) => {
            return response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "text/plain; charset=utf-8",
                error.into_bytes(),
            );
        }
    };
    if !archive_path.is_file() {
        return response(
            StatusCode::SERVICE_UNAVAILABLE,
            "text/plain; charset=utf-8",
            b"Download the Draw.io runtime in Settings > Plugins.".to_vec(),
        );
    }
    let file = match File::open(&archive_path) {
        Ok(file) => file,
        Err(error) => {
            eprintln!("Could not open Draw.io runtime: {error}");
            return response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "text/plain; charset=utf-8",
                b"Could not open Draw.io runtime.".to_vec(),
            );
        }
    };
    let mut archive = match ZipArchive::new(file) {
        Ok(archive) => archive,
        Err(error) => {
            eprintln!("Draw.io runtime archive is invalid: {error}");
            return response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "text/plain; charset=utf-8",
                b"Draw.io runtime archive is invalid.".to_vec(),
            );
        }
    };
    let bytes = match read_archive_asset(&mut archive, &path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("{error}");
            return response(
                StatusCode::NOT_FOUND,
                "text/plain; charset=utf-8",
                b"Draw.io asset not found.".to_vec(),
            );
        }
    };
    let body = if request.method() == Method::HEAD {
        Vec::new()
    } else {
        bytes
    };
    let mut response = response(StatusCode::OK, content_type(&path), body);
    if path == "index.html" {
        response.headers_mut().insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(DRAWIO_CSP),
        );
    }
    response
}

#[cfg(test)]
mod tests {
    use std::io::{Cursor, Write};

    use zip::{ZipArchive, write::SimpleFileOptions};

    use super::{decode_asset_path, is_drawio_host, read_archive_asset};

    #[test]
    fn accepts_platform_specific_drawio_hosts() {
        assert!(is_drawio_host(Some("drawio.localhost")));
        assert!(is_drawio_host(Some("localhost")));
        assert!(is_drawio_host(Some("LOCALHOST")));
        assert!(!is_drawio_host(Some("example.com")));
        assert!(!is_drawio_host(None));
    }

    #[test]
    fn drawio_asset_paths_are_decoded_and_confined() {
        assert_eq!(
            decode_asset_path("/styles/default%20theme.xml").unwrap(),
            "styles/default theme.xml"
        );
        assert!(decode_asset_path("/%2e%2e/secret").is_err());
        assert!(decode_asset_path("/folder%5csecret").is_err());
    }

    #[test]
    fn reads_assets_from_the_downloaded_war_layout() {
        let cursor = Cursor::new(Vec::new());
        let mut writer = zip::ZipWriter::new(cursor);
        writer
            .start_file("index.html", SimpleFileOptions::default())
            .unwrap();
        writer.write_all(b"<html></html>").unwrap();
        let cursor = writer.finish().unwrap();
        let mut archive = ZipArchive::new(cursor).unwrap();
        assert_eq!(
            read_archive_asset(&mut archive, "index.html").unwrap(),
            b"<html></html>"
        );
    }
}
