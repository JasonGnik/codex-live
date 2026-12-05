//! GET client for the Grok Build Cloud Agents API.
//!
//! This is the only HTTP exit. It sends `Authorization: Basic` (the `-u KEY:` form)
//! and never puts the key in the URL or in an error string. Write methods are not
//! implemented: the feed must not create, steer, cancel, or archive an agent.

use std::io::Read;
use std::time::Duration;

pub struct GetResponse {
    pub status: u16,
    pub retry_after_secs: Option<u64>,
    pub body: String,
}

pub trait CloudGet: Send + Sync {
    fn get(&self, url: &str, authorization: &str) -> GetResponse;
}

pub struct UreqGet {
    agent: ureq::Agent,
}

impl Default for UreqGet {
    fn default() -> Self {
        Self::new()
    }
}

impl UreqGet {
    pub fn new() -> Self {
        let agent = ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(10))
            .redirects(0)
            .build();
        Self { agent }
    }
}

impl CloudGet for UreqGet {
    fn get(&self, url: &str, authorization: &str) -> GetResponse {
        if !url_is_safe(url) {
            return GetResponse {
                status: 0,
                retry_after_secs: None,
                body: String::new(),
            };
        }
        match self
            .agent
            .get(url)
            .set("Authorization", authorization)
            .set("Accept", "application/json")
            .call()
        {
            Ok(resp) => read_resp(resp),
            Err(ureq::Error::Status(_, resp)) => read_resp(resp),
            Err(_) => GetResponse {
                status: 0,
                retry_after_secs: None,
                body: String::new(),
            },
        }
    }
}

fn read_resp(resp: ureq::Response) -> GetResponse {
    let status = resp.status();
    let retry_after_secs = resp
        .header("retry-after")
        .and_then(|v| v.trim().parse().ok());
    let mut buf = Vec::new();
    let _ = resp.into_reader().take(1_000_000).read_to_end(&mut buf);
    GetResponse {
        status,
        retry_after_secs,
        body: String::from_utf8_lossy(&buf).into_owned(),
    }
}

fn url_is_safe(url: &str) -> bool {
    let Some(rest) = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
    else {
        return false;
    };
    !rest.contains('@') && !rest.contains(' ')
}

pub fn basic_authorization(key: &str) -> String {
    format!("Basic {}", b64(format!("{key}:").as_bytes()))
}

fn b64(data: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    let mut i = 0;
    while i + 3 <= data.len() {
        let n = ((data[i] as u32) << 16) | ((data[i + 1] as u32) << 8) | data[i + 2] as u32;
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push(T[((n >> 6) & 63) as usize] as char);
        out.push(T[(n & 63) as usize] as char);
        i += 3;
    }
    let rem = data.len() - i;
    if rem == 1 {
        let n = (data[i] as u32) << 16;
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((data[i] as u32) << 16) | ((data[i + 1] as u32) << 8);
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push(T[((n >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

pub fn note(msg: &str) {
    eprintln!("codex-live: {msg}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::Path;

    #[test]
    fn basic_header_is_key_colon() {
        let header = basic_authorization("fixture-key");
        assert!(header.starts_with("Basic "));
        assert_eq!(header, "Basic Zml4dHVyZS1rZXk6");
    }

    #[test]
    fn adapters_are_get_only_and_do_not_open_credential_files() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/source");
        for name in ["cloud_http.rs", "grok_cloud.rs", "codex_cloud.rs"] {
            let text = fs::read_to_string(dir.join(name)).unwrap();
            // The assertions below name the banned calls, so this file's tests are excluded.
            let prod = text.split("#[cfg(test)]").next().unwrap_or(&text);
            let lower = prod.to_ascii_lowercase();
            assert!(!lower.contains(".post("), "{name}");
            assert!(!prod.contains("POST"), "{name}");
            assert!(!prod.contains("auth.json"), "{name}");
            assert!(!lower.contains("chatgpt.com"), "{name}");
            assert!(!lower.contains("/wham"), "{name}");
            assert!(!lower.contains("api.openai.com"), "{name}");
        }
    }
}
