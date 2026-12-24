//! Node's `fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(…) })` for the import, with the messages of its
//! errors, which a person reads on the page.
use std::io::Read;
use std::time::{Duration, Instant};

use url::Url;

use crate::ev;

pub struct Page {
    pub status: u16,
    /// where the redirects ended, without what stands after #
    pub url: String,
    pub body: Vec<u8>,
}
impl Page {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
    /// `await res.text()`: always UTF-8, whatever the page says
    pub fn text(&self) -> String {
        String::from_utf8_lossy(self.body.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&self.body)).into_owned()
    }
}

const FAILED: &str = "fetch failed";
const CUT: &str = "terminated";
const LATE: &str = "The operation was aborted due to timeout";

/// `post`: the content type and the body to send. The whole of it, redirects and body too, fits in `ms`.
pub async fn fetch(url: String, headers: Vec<(&'static str, String)>, post: Option<(String, Vec<u8>)>, ms: u64) -> Result<Page, String> {
    ev::aside(move || run(&url, &headers, post, Instant::now() + Duration::from_millis(ms))).await
}

fn run(address: &str, headers: &[(&str, String)], mut post: Option<(String, Vec<u8>)>, until: Instant) -> Result<Page, String> {
    let mut url = Url::parse(address).map_err(|_| format!("Failed to parse URL from {address}"))?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(format!("Request cannot be constructed from a URL that includes credentials: {address}"));
    }
    url.set_fragment(None);
    // the first request and 20 redirects
    for _ in 0..=20 {
        if !matches!(url.scheme(), "http" | "https") {
            return Err(FAILED.into());
        }
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(LATE.into());
        }
        let agent: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).proxy(None).timeout_global(Some(left)).build().into();
        let codings = if url.scheme() == "https" { "br, gzip, deflate" } else { "gzip, deflate" };
        let mut all: Vec<(&str, &str)> = headers.iter().map(|(k, v)| (*k, &**v)).collect();
        for h in [("accept", "*/*"), ("accept-language", "*"), ("sec-fetch-mode", "cors"), ("user-agent", "node"), ("accept-encoding", codings)] {
            if !all.iter().any(|a| a.0 == h.0) {
                all.push(h);
            }
        }
        let res = match &post {
            Some((kind, body)) => all.iter().fold(agent.post(url.as_str()).header("content-type", kind), |r, h| r.header(h.0, h.1)).send(&body[..]),
            None => all.iter().fold(agent.get(url.as_str()), |r, h| r.header(h.0, h.1)).call(),
        };
        let res = res.map_err(|e| if matches!(e, ureq::Error::Timeout(_)) { LATE } else { FAILED })?;
        let status = res.status().as_u16();
        let head = |name: &str| res.headers().get_all(name).iter().map(|v| String::from_utf8_lossy(v.as_bytes())).collect::<Vec<_>>().join(", ");
        if matches!(status, 301 | 302 | 303 | 307 | 308) && res.headers().contains_key("location") {
            url = url.join(&head("location")).map_err(|_| FAILED)?;
            url.set_fragment(None);
            if status < 307 {
                post = None;
            }
            continue;
        }
        let coded = head("content-encoding");
        let mut body = vec![];
        if let Err(e) = res.into_body().into_reader().read_to_end(&mut body) {
            return Err(if matches!(ureq::Error::from(e), ureq::Error::Timeout(_)) { LATE } else { CUT }.into());
        }
        return Ok(Page { status, url: url.into(), body: decode(body, &coded)? });
    }
    Err(FAILED.into())
}

/// The body without its codings, the last one first. An unknown one leaves the body as it came, a body cut short gives
/// what is there.
fn decode(body: Vec<u8>, coded: &str) -> Result<Vec<u8>, String> {
    let codings: Vec<String> = coded.split(',').map(|c| c.trim().to_ascii_lowercase()).filter(|c| !c.is_empty()).collect();
    if codings.iter().any(|c| !matches!(&**c, "gzip" | "x-gzip" | "deflate" | "br")) {
        return Ok(body);
    }
    codings.iter().rev().try_fold(body, |body, coding| {
        if body.is_empty() {
            return Ok(body);
        }
        let mut out = vec![];
        let read = match &**coding {
            "br" => brotli::Decompressor::new(&body[..], 4096).read_to_end(&mut out).or(Ok(0)),
            // a server may send deflate without the zlib header it should have
            "deflate" if body[0] & 15 == 8 => flate2::read::ZlibDecoder::new(&body[..]).read_to_end(&mut out),
            "deflate" => flate2::read::DeflateDecoder::new(&body[..]).read_to_end(&mut out),
            _ => flate2::read::MultiGzDecoder::new(&body[..]).read_to_end(&mut out),
        };
        match read {
            Err(e) if e.kind() != std::io::ErrorKind::UnexpectedEof => Err(CUT.into()),
            _ => Ok(out),
        }
    })
}
