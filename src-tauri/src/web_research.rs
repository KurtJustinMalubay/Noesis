use std::{net::IpAddr, time::Duration};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_RESPONSE_BYTES: usize = 512 * 1024;
const USER_AGENT: &str = "NoesisStudyApp/2.1 (https://github.com/noesis; structured-source-grounding)";
const MAX_EXTRACT_CHARS: usize = 3600;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WebSourceResult {
    pub source_api: String,
    pub title: String,
    pub url: String,
    pub domain: String,
    pub content: String,
}

fn build_client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent(USER_AGENT)
        .build()
        .map_err(|error| AppError::network(format!("Could not create web research HTTP client: {error}")))
}

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || v4.octets()[0] == 0
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
        }
    }
}

pub(crate) fn validate_external_url(raw_url: &str, allow_local_http: bool) -> AppResult<reqwest::Url> {
    let parsed = reqwest::Url::parse(raw_url.trim())
        .map_err(|error| AppError::validation(format!("Invalid URL: {error}")))?;
    let host = parsed
        .host_str()
        .ok_or_else(|| AppError::validation("URL must include a hostname."))?
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_lowercase();

    let is_local_host = host == "localhost"
        || host.ends_with(".localhost")
        || host == "127.0.0.1"
        || host == "::1";

    match parsed.scheme() {
        "https" => {}
        "http" if allow_local_host_ok(allow_local_http, is_local_host) => {}
        _ => {
            return Err(AppError::validation(
                "Web research endpoints must use HTTPS (HTTP is only allowed for localhost SearXNG).",
            ));
        }
    }

    if !allow_local_http && is_local_host {
        return Err(AppError::validation("Local addresses are blocked for external web search."));
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        if !(allow_local_http && ip.is_loopback()) && is_disallowed_ip(ip) {
            return Err(AppError::validation("Private or link-local IP addresses are blocked."));
        }
    } else if !allow_local_http && host.ends_with(".local") {
        return Err(AppError::validation("Local network hostnames are blocked."));
    }

    Ok(parsed)
}

fn allow_local_host_ok(allow_local_http: bool, is_local_host: bool) -> bool {
    allow_local_http && is_local_host
}

fn extract_domain(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_lowercase()))
        .unwrap_or_default()
}

fn clean_whitespace(text: &str) -> String {
    let mut out = String::with_capacity(text.len().min(MAX_EXTRACT_CHARS + 64));
    let mut last_was_blank = false;
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            if !last_was_blank && !out.is_empty() {
                out.push_str("\n\n");
                last_was_blank = true;
            }
            continue;
        }
        if !out.is_empty() && !last_was_blank {
            out.push('\n');
        }
        out.push_str(line);
        last_was_blank = false;
        if out.len() >= MAX_EXTRACT_CHARS {
            break;
        }
    }
    if out.len() > MAX_EXTRACT_CHARS {
        let mut end = MAX_EXTRACT_CHARS;
        while !out.is_char_boundary(end) {
            end -= 1;
        }
        out.truncate(end);
    }
    out.trim().to_string()
}

fn decode_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn extract_xml_tag(block: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}");
    let start_idx = block.find(&open)?;
    let after_open = &block[start_idx..];
    let gt = after_open.find('>')?;
    let content_start = start_idx + gt + 1;
    let close = format!("</{tag}>");
    let end_rel = block[content_start..].find(&close)?;
    Some(decode_xml_entities(&block[content_start..content_start + end_rel]))
}

async fn read_limited_text(response: reqwest::Response) -> AppResult<String> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| AppError::network(format!("Web response failed: {error}")))?;
        let remaining = MAX_RESPONSE_BYTES.saturating_sub(bytes.len());
        if remaining == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub(crate) fn parse_mediawiki_extracts(json_text: &str, source_api: &str, domain: &str) -> Vec<WebSourceResult> {
    let Ok(payload) = serde_json::from_str::<Value>(json_text) else {
        return Vec::new();
    };
    let Some(pages) = payload.get("query").and_then(|q| q.get("pages")).and_then(Value::as_object) else {
        return Vec::new();
    };
    let mut ranked: Vec<(i64, WebSourceResult)> = Vec::new();
    for page in pages.values() {
        let title = page.get("title").and_then(Value::as_str).unwrap_or("").trim();
        let extract = page.get("extract").and_then(Value::as_str).unwrap_or("").trim();
        if title.is_empty() || extract.len() < 80 {
            continue;
        }
        let url = page
            .get("fullurl")
            .and_then(Value::as_str)
            .filter(|u| u.starts_with("https://"))
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| {
                let slug = title.replace(' ', "_");
                format!("https://{domain}/wiki/{slug}")
            });
        let index = page.get("index").and_then(Value::as_i64).unwrap_or(99);
        ranked.push((
            index,
            WebSourceResult {
                source_api: source_api.to_string(),
                title: title.to_string(),
                domain: domain.to_string(),
                url,
                content: clean_whitespace(extract),
            },
        ));
    }
    ranked.sort_by_key(|(idx, _)| *idx);
    ranked.into_iter().map(|(_, item)| item).collect()
}

pub(crate) fn parse_mdn_search(json_text: &str, max_items: usize) -> Vec<WebSourceResult> {
    let Ok(payload) = serde_json::from_str::<Value>(json_text) else {
        return Vec::new();
    };
    let Some(docs) = payload.get("documents").and_then(Value::as_array) else {
        return Vec::new();
    };
    docs.iter()
        .take(max_items)
        .filter_map(|doc| {
            let title = doc.get("title").and_then(Value::as_str)?.trim();
            let mdn_url = doc.get("mdn_url").and_then(Value::as_str)?.trim();
            let summary = doc.get("summary").and_then(Value::as_str).unwrap_or("").trim();
            if title.is_empty() || summary.len() < 30 || !mdn_url.starts_with('/') {
                return None;
            }
            Some(WebSourceResult {
                source_api: "mdn".to_string(),
                title: title.to_string(),
                url: format!("https://developer.mozilla.org{mdn_url}"),
                domain: "developer.mozilla.org".to_string(),
                content: clean_whitespace(summary),
            })
        })
        .collect()
}

pub(crate) fn parse_arxiv_atom(xml_text: &str, max_items: usize) -> Vec<WebSourceResult> {
    let mut results = Vec::new();
    let mut rest = xml_text;
    while results.len() < max_items {
        let Some(entry_start) = rest.find("<entry>") else {
            break;
        };
        let after = &rest[entry_start + 7..];
        let Some(entry_end) = after.find("</entry>") else {
            break;
        };
        let block = &after[..entry_end];
        rest = &after[entry_end + 8..];

        let title = extract_xml_tag(block, "title").map(|t| clean_whitespace(&t).replace('\n', " "));
        let summary = extract_xml_tag(block, "summary").map(|s| clean_whitespace(&s).replace('\n', " "));
        let id = extract_xml_tag(block, "id").map(|s| s.trim().to_string());
        if let (Some(title), Some(summary), Some(id)) = (title, summary, id) {
            if !title.is_empty() && summary.len() >= 60 && id.starts_with("http") {
                let url = id.replacen("http://", "https://", 1);
                results.push(WebSourceResult {
                    source_api: "arxiv".to_string(),
                    title,
                    url,
                    domain: "arxiv.org".to_string(),
                    content: summary,
                });
            }
        }
    }
    results
}

pub(crate) fn parse_tavily_response(json_text: &str, max_items: usize) -> Vec<WebSourceResult> {
    let Ok(payload) = serde_json::from_str::<Value>(json_text) else {
        return Vec::new();
    };
    let Some(items) = payload.get("results").and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .take(max_items)
        .filter_map(|item| {
            let url = item.get("url").and_then(Value::as_str)?.trim();
            if !url.starts_with("https://") && !url.starts_with("http://") {
                return None;
            }
            let title = item.get("title").and_then(Value::as_str).unwrap_or(url).trim();
            let content = item.get("content").and_then(Value::as_str).unwrap_or("").trim();
            if content.len() < 40 {
                return None;
            }
            Some(WebSourceResult {
                source_api: "tavily".to_string(),
                title: title.to_string(),
                domain: extract_domain(url),
                url: url.to_string(),
                content: clean_whitespace(content),
            })
        })
        .collect()
}

pub(crate) fn parse_brave_response(json_text: &str, max_items: usize) -> Vec<WebSourceResult> {
    let Ok(payload) = serde_json::from_str::<Value>(json_text) else {
        return Vec::new();
    };
    let Some(items) = payload.get("web").and_then(|w| w.get("results")).and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .take(max_items)
        .filter_map(|item| {
            let url = item.get("url").and_then(Value::as_str)?.trim();
            if !url.starts_with("https://") && !url.starts_with("http://") {
                return None;
            }
            let title = item.get("title").and_then(Value::as_str).unwrap_or(url).trim();
            let description = item.get("description").and_then(Value::as_str).unwrap_or("").trim();
            if description.len() < 30 {
                return None;
            }
            Some(WebSourceResult {
                source_api: "brave".to_string(),
                title: title.to_string(),
                domain: extract_domain(url),
                url: url.to_string(),
                content: clean_whitespace(description),
            })
        })
        .collect()
}

pub(crate) fn parse_searxng_response(json_text: &str, max_items: usize) -> Vec<WebSourceResult> {
    let Ok(payload) = serde_json::from_str::<Value>(json_text) else {
        return Vec::new();
    };
    let Some(items) = payload.get("results").and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .take(max_items)
        .filter_map(|item| {
            let url = item.get("url").and_then(Value::as_str)?.trim();
            if !url.starts_with("https://") && !url.starts_with("http://") {
                return None;
            }
            let title = item.get("title").and_then(Value::as_str).unwrap_or(url).trim();
            let content = item.get("content").and_then(Value::as_str).unwrap_or("").trim();
            if content.len() < 30 {
                return None;
            }
            Some(WebSourceResult {
                source_api: "searxng".to_string(),
                title: title.to_string(),
                domain: extract_domain(url),
                url: url.to_string(),
                content: clean_whitespace(content),
            })
        })
        .collect()
}

fn looks_like_web_or_cs_topic(text: &str) -> bool {
    let lower = text.to_lowercase();
    [
        "javascript", "typescript", "html", "css", "dom", "http", "api", "browser",
        "async", "promise", "closure", "prototype", "flexbox", "grid", "svg", "canvas",
        "webgl", "fetch", "cors", "cookie", "json", "regex", "array", "object", "event",
        "algorithm", "data structure", "linked list", "pointer", "hash table", "binary tree",
        "graph", "tcp", "udp", "dns", "sql", "rest", "oauth", "websocket", "rust", "python",
        "compiler", "memory", "thread", "concurrency",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn looks_like_stem_topic(text: &str) -> bool {
    let lower = text.to_lowercase();
    [
        "theorem", "quantum", "matrix", "eigenvalue", "calculus", "integral", "derivative",
        "differential", "probability", "bayesian", "distribution", "entropy", "neural",
        "gradient", "optimization", "transformer", "algorithm", "complexity", "graph theory",
        "cryptography", "thermodynamics", "electromagnetism", "relativity", "fourier",
        "laplace", "linear algebra", "topology", "physics", "statistics", "machine learning",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

async fn fetch_mediawiki(
    client: &reqwest::Client,
    domain: &str,
    source_api: &str,
    query: &str,
    limit: usize,
) -> Vec<WebSourceResult> {
    let Ok(url) = reqwest::Url::parse_with_params(
        &format!("https://{domain}/w/api.php"),
        &[
            ("action", "query"),
            ("generator", "search"),
            ("gsrsearch", query),
            ("gsrnamespace", "0"),
            ("gsrlimit", &limit.to_string()),
            ("prop", "extracts|info"),
            ("exintro", "0"),
            ("explaintext", "1"),
            ("exchars", "2800"),
            ("inprop", "url"),
            ("format", "json"),
            ("origin", "*"),
        ],
    ) else {
        return Vec::new();
    };
    let Ok(response) = client.get(url).send().await else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    let Ok(body) = read_limited_text(response).await else {
        return Vec::new();
    };
    parse_mediawiki_extracts(&body, source_api, domain)
}

async fn fetch_mdn(client: &reqwest::Client, query: &str, limit: usize) -> Vec<WebSourceResult> {
    let Ok(url) = reqwest::Url::parse_with_params(
        "https://developer.mozilla.org/api/v1/search",
        &[("q", query), ("locale", "en-US")],
    ) else {
        return Vec::new();
    };
    let Ok(response) = client.get(url).send().await else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    let Ok(body) = read_limited_text(response).await else {
        return Vec::new();
    };
    parse_mdn_search(&body, limit)
}

async fn fetch_arxiv(client: &reqwest::Client, query: &str, limit: usize) -> Vec<WebSourceResult> {
    let search_query = format!("all:{query}");
    let Ok(url) = reqwest::Url::parse_with_params(
        "https://export.arxiv.org/api/query",
        &[
            ("search_query", search_query.as_str()),
            ("start", "0"),
            ("max_results", &limit.to_string()),
            ("sortBy", "relevance"),
        ],
    ) else {
        return Vec::new();
    };
    let Ok(response) = client.get(url).send().await else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    let Ok(body) = read_limited_text(response).await else {
        return Vec::new();
    };
    parse_arxiv_atom(&body, limit)
}

#[tauri::command]
pub async fn web_search_open_sources(
    query: String,
    topic_hint: Option<String>,
    max_results: Option<usize>,
) -> AppResult<Vec<WebSourceResult>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let limit = max_results.unwrap_or(6).clamp(1, 10);
    let hint = topic_hint.unwrap_or_default();
    let combined = format!("{trimmed} {hint}");
    let client = build_client()?;

    let wiki_fut = fetch_mediawiki(&client, "en.wikipedia.org", "wikipedia", trimmed, 3);
    let books_fut = fetch_mediawiki(&client, "en.wikibooks.org", "wikibooks", trimmed, 2);
    let run_mdn = looks_like_web_or_cs_topic(&combined);
    let run_arxiv = looks_like_stem_topic(&combined);

    let mdn_fut = async {
        if run_mdn {
            fetch_mdn(&client, trimmed, 2).await
        } else {
            Vec::new()
        }
    };
    let arxiv_fut = async {
        if run_arxiv {
            fetch_arxiv(&client, trimmed, 2).await
        } else {
            Vec::new()
        }
    };

    let (wiki, books, mdn, arxiv) = futures_util::join!(wiki_fut, books_fut, mdn_fut, arxiv_fut);

    let mut merged = Vec::new();
    merged.extend(wiki);
    merged.extend(books);
    merged.extend(mdn);
    merged.extend(arxiv);
    merged.truncate(limit);
    Ok(merged)
}

#[tauri::command]
pub async fn web_search_byok(
    provider: String,
    query: String,
    api_key: Option<String>,
    base_url: Option<String>,
    max_results: Option<usize>,
) -> AppResult<Vec<WebSourceResult>> {
    let trimmed_query = query.trim();
    if trimmed_query.is_empty() {
        return Ok(Vec::new());
    }
    let limit = max_results.unwrap_or(5).clamp(1, 10);
    let client = build_client()?;

    match provider.trim().to_lowercase().as_str() {
        "tavily" => {
            let key = api_key
                .map(|k| k.trim().to_string())
                .filter(|k| !k.is_empty())
                .ok_or_else(|| AppError::validation("Missing Tavily API key."))?;
            let response = client
                .post("https://api.tavily.com/search")
                .json(&serde_json::json!({
                    "api_key": key,
                    "query": trimmed_query,
                    "search_depth": "basic",
                    "max_results": limit,
                    "include_answer": false,
                }))
                .send()
                .await
                .map_err(|error| AppError::network(format!("Tavily search failed: {error}")))?;
            if !response.status().is_success() {
                return Err(AppError::network(format!(
                    "Tavily search returned HTTP {}.",
                    response.status().as_u16()
                )));
            }
            let body = read_limited_text(response).await?;
            Ok(parse_tavily_response(&body, limit))
        }
        "brave" => {
            let key = api_key
                .map(|k| k.trim().to_string())
                .filter(|k| !k.is_empty())
                .ok_or_else(|| AppError::validation("Missing Brave Search API key."))?;
            let url = reqwest::Url::parse_with_params(
                "https://api.search.brave.com/res/v1/web/search",
                &[("q", trimmed_query), ("count", &limit.to_string())],
            )
            .map_err(|error| AppError::validation(error.to_string()))?;
            let response = client
                .get(url)
                .header("Accept", "application/json")
                .header("X-Subscription-Token", key)
                .send()
                .await
                .map_err(|error| AppError::network(format!("Brave search failed: {error}")))?;
            if !response.status().is_success() {
                return Err(AppError::network(format!(
                    "Brave search returned HTTP {}.",
                    response.status().as_u16()
                )));
            }
            let body = read_limited_text(response).await?;
            Ok(parse_brave_response(&body, limit))
        }
        "searxng" => {
            let raw_base = base_url
                .map(|u| u.trim().to_string())
                .filter(|u| !u.is_empty())
                .ok_or_else(|| AppError::validation("Missing SearXNG base URL."))?;
            let mut parsed = validate_external_url(&raw_base, true)?;
            let path = parsed.path().trim_end_matches('/');
            parsed.set_path(&format!("{path}/search"));
            parsed
                .query_pairs_mut()
                .clear()
                .append_pair("q", trimmed_query)
                .append_pair("format", "json");
            let response = client
                .get(parsed)
                .header("Accept", "application/json")
                .send()
                .await
                .map_err(|error| AppError::network(format!("SearXNG search failed: {error}")))?;
            if !response.status().is_success() {
                return Err(AppError::network(format!(
                    "SearXNG search returned HTTP {}.",
                    response.status().as_u16()
                )));
            }
            let body = read_limited_text(response).await?;
            Ok(parse_searxng_response(&body, limit))
        }
        other => Err(AppError::validation(format!("Unsupported web search provider: {other}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_external_urls() {
        assert!(validate_external_url("https://en.wikipedia.org/w/api.php", false).is_ok());
        assert!(validate_external_url("http://en.wikipedia.org/w/api.php", false).is_err());
        assert!(validate_external_url("https://127.0.0.1/search", false).is_err());
        assert!(validate_external_url("https://169.254.169.254/latest/meta-data", false).is_err());
        assert!(validate_external_url("https://10.0.0.1/search", false).is_err());
        assert!(validate_external_url("file:///etc/passwd", true).is_err());
        assert!(validate_external_url("http://localhost:8080/search", true).is_ok());
        assert!(validate_external_url("http://192.168.1.5:8080/search", true).is_err());
    }

    #[test]
    fn parses_mediawiki_extracts() {
        let json = r#"{
          "query": {
            "pages": {
              "2": {
                "index": 2,
                "title": "Doubly linked list",
                "fullurl": "https://en.wikipedia.org/wiki/Doubly_linked_list",
                "extract": "In computer science, a doubly linked list is a linked data structure that consists of sequentially linked records called nodes."
              },
              "1": {
                "index": 1,
                "title": "Linked list",
                "fullurl": "https://en.wikipedia.org/wiki/Linked_list",
                "extract": "In computer science, a linked list is a linear collection of data elements whose order is not given by their physical placement in memory."
              },
              "3": { "index": 3, "title": "Too short", "extract": "Short" }
            }
          }
        }"#;
        let items = parse_mediawiki_extracts(json, "wikipedia", "en.wikipedia.org");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].title, "Linked list");
        assert_eq!(items[0].source_api, "wikipedia");
        assert_eq!(items[1].title, "Doubly linked list");
    }

    #[test]
    fn parses_mdn_search_response() {
        let json = r#"{
          "documents": [
            {
              "title": "Array",
              "mdn_url": "/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array",
              "summary": "The Array object enables storing a collection of multiple items under a single variable name."
            }
          ]
        }"#;
        let items = parse_mdn_search(json, 3);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].url, "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array");
    }

    #[test]
    fn parses_arxiv_atom_feed() {
        let xml = r#"<feed>
          <entry>
            <id>http://arxiv.org/abs/1706.03762</id>
            <title>Attention Is All You Need</title>
            <summary>We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.</summary>
          </entry>
        </feed>"#;
        let items = parse_arxiv_atom(xml, 2);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].url, "https://arxiv.org/abs/1706.03762");
        assert_eq!(items[0].title, "Attention Is All You Need");
    }

    #[test]
    fn parses_byok_responses() {
        let tavily = r#"{"results":[{"title":"Docs","url":"https://example.edu/guide","content":"This is a clean reference guide about linked list pointers and traversal complexity."}]}"#;
        assert_eq!(parse_tavily_response(tavily, 5).len(), 1);

        let brave = r#"{"web":{"results":[{"title":"Guide","url":"https://example.org/post","description":"Linked lists store nodes dynamically on the heap with pointer references."}]}}"#;
        assert_eq!(parse_brave_response(brave, 5).len(), 1);

        let searxng = r#"{"results":[{"title":"Wiki","url":"https://en.wikipedia.org/wiki/Linked_list","content":"A linked list is a linear collection of nodes linked by pointers."}]}"#;
        assert_eq!(parse_searxng_response(searxng, 5).len(), 1);
    }
}
