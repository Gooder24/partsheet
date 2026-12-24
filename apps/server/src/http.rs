//! Listens, serves the files of the built page and hands every other request to `kit`.
use std::cell::Cell;
use std::collections::HashMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll};
use std::time::Duration;

use bytes::Bytes;
use futures_util::Stream;
use http_body_util::{BodyExt, Limited};
use hyper::body::{Body as _, Frame, Incoming, SizeHint};
use hyper::header::HeaderValue;
use hyper::{Method, Request, Response};
use hyper_util::rt::{TokioIo, TokioTimer};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};

use crate::ev::{Body, Ev, Resp, latin};
use crate::kit::{self, Asset, Kostra};
use crate::{js, re};

struct Site {
    dir: PathBuf,
    kostra: Kostra,
    files: HashMap<String, Asset>,
    /// the largest body, BODY_SIZE_LIMIT: a recording or photos for the import; the recordings service takes 50 MB
    limit: usize,
}

fn env(name: &str, or: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| or.into())
}
fn bytes_of(v: &str) -> usize {
    let unit = match v.chars().last().map(|c| c.to_ascii_uppercase()) {
        Some('K') => 1 << 10,
        Some('M') => 1 << 20,
        Some('G') => 1 << 30,
        _ => 1,
    };
    let n = if unit == 1 { v } else { &v[..v.len() - 1] };
    n.parse::<usize>().unwrap_or_else(|_| panic!("Invalid BODY_SIZE_LIMIT: '{v}'")) * unit
}

pub async fn serve() {
    let dir = PathBuf::from(env("PARTSHEET_BUILD", "build"));
    let text = std::fs::read_to_string(dir.join("kostra.json")).unwrap_or_else(|e| panic!("{}: {e} (node apps/server/kostra.mjs)", dir.join("kostra.json").display()));
    let mut kostra: Kostra = serde_json::from_str(&text).expect("kostra.json");
    let files = std::mem::take(&mut kostra.files).into_iter().collect();
    let site = Rc::new(Site { dir: dir.join("client"), kostra, files, limit: bytes_of(&env("BODY_SIZE_LIMIT", "55M")) });
    let (host, port) = (env("HOST", "0.0.0.0"), env("PORT", "3000"));
    let listener = TcpListener::bind(format!("{host}:{port}")).await.unwrap_or_else(|e| panic!("{host}:{port}: {e}"));
    println!("Listening on http://{host}:{port}");
    let open = Rc::new(Cell::new(0usize));
    let (mut term, mut int) = (signal(SignalKind::terminate()).expect("signal"), signal(SignalKind::interrupt()).expect("signal"));
    let (stop, _) = tokio::sync::watch::channel(false);
    loop {
        let stream = tokio::select! {
            c = listener.accept() => match c {
                Ok((s, _)) => s,
                Err(e) => {
                    eprintln!("accept: {e}");
                    crate::ev::sleep(100).await;
                    continue;
                }
            },
            _ = term.recv() => break,
            _ = int.recv() => break,
        };
        let _ = stream.set_nodelay(true);
        let (site, open, mut stopped) = (site.clone(), open.clone(), stop.subscribe());
        open.set(open.get() + 1);
        tokio::task::spawn_local(async move {
            let service = hyper::service::service_fn(move |req| {
                let site = site.clone();
                async move { Ok::<_, Infallible>(one(&site, req).await) }
            });
            let conn = hyper::server::conn::http1::Builder::new().timer(TokioTimer::new()).header_read_timeout(Duration::from_secs(65)).max_buf_size(64 * 1024).serve_connection(TokioIo::new(stream), service);
            tokio::pin!(conn);
            tokio::select! {
                _ = conn.as_mut() => {}
                _ = stopped.changed() => {
                    conn.as_mut().graceful_shutdown();
                    let _ = conn.await;
                }
            }
            open.set(open.get() - 1);
        });
    }
    // answers under way may finish; a live stream would never
    drop(listener);
    let _ = stop.send(true);
    for _ in 0..50 {
        if open.get() == 0 {
            break;
        }
        crate::ev::sleep(100).await;
    }
}

async fn one(site: &Site, req: Request<Incoming>) -> Response<Sent> {
    let (parts, body) = req.into_parts();
    let target = parts.uri.path_and_query().map_or("/", |p| p.as_str()).to_string();
    let (method, headers) = (parts.method, parts.headers);
    let mut res = match file(site, &method, &target, &headers) {
        Some(r) => r,
        None => page(site, method.clone(), &target, headers.clone(), body).await,
    };
    // Only the hashed files under /_app/immutable/ may be kept by a proxy. Everything else changes with a build, and
    // Cloudflare would otherwise keep service-worker.js for hours, so phones ran the old app against the new server.
    if !target.starts_with("/_app/immutable/") && !res.headers.contains_key("cache-control") {
        res.headers.insert("cache-control", latin("no-cache"));
    }
    // Failed requests go to the journal: a phone's 404 is otherwise invisible here.
    if res.status >= 400 {
        let h = |n: &str| headers.get(n).map_or("-".into(), |v| String::from_utf8_lossy(v.as_bytes()).into_owned());
        println!("{} {method} {target} sw={} ref={} ua={}", res.status, h("service-worker"), h("referer"), h("user-agent"));
    }
    let mut out = Response::new(Sent(if method == Method::HEAD { Body::Empty } else { res.body }));
    *out.status_mut() = hyper::StatusCode::from_u16(res.status).expect("status");
    *out.headers_mut() = res.headers;
    out
}

async fn page(site: &Site, method: Method, target: &str, headers: hyper::HeaderMap, body: Incoming) -> Resp {
    let Some(url) = kit::origin(&headers).and_then(|o| url::Url::parse(&format!("{}{target}", o.origin().ascii_serialization())).ok()) else { return Resp::text(400, "Bad Request") };
    // the rest of a body that is too large is not read, so the connection ends here
    let too_large = || Resp::json(&serde_json::json!({ "status": 413, "message": "Payload Too Large" })).status(413).with("connection", "close");
    let body = if method == Method::GET || method == Method::HEAD {
        Bytes::new()
    } else if body.size_hint().lower() > site.limit as u64 {
        return too_large();
    } else {
        match Limited::new(body, site.limit).collect().await {
            Ok(b) => b.to_bytes(),
            Err(_) => return too_large(),
        }
    };
    kit::answer(&site.kostra, Ev::new(method, url, headers, body)).await
}

/// A file of the built page; everything about it is known since the build.
fn file(site: &Site, method: &Method, target: &str, headers: &hyper::HeaderMap) -> Option<Resp> {
    let path = target.split('?').next().unwrap_or(target);
    let decoded = path.split("%25").map(js::decode_uri).collect::<Option<Vec<_>>>().map(|p| p.join("%25"));
    let asset = site.files.get(decoded.as_deref().unwrap_or(path))?;
    if method != Method::GET && method != Method::HEAD {
        return Some(Resp::new(405).with("allow", "GET, HEAD"));
    }
    let h = |n: &str| headers.get(n).and_then(|v| v.to_str().ok());
    let how = h("accept-encoding").and_then(|a| encoding(a, asset));
    let (mut size, mut name, mut etag) = (asset.size, asset.file.clone(), format!("\"{}\"", asset.etag));
    if let Some((ext, len)) = how {
        (size, name, etag) = (len, format!("{name}.{ext}"), format!("\"{}.{ext}\"", asset.etag));
    }
    let mut r = Resp::new(200).with("etag", &etag);
    if asset.br.is_some() || asset.gz.is_some() {
        r = r.with("vary", "Accept-Encoding");
    }
    if path.starts_with("/_app/immutable/") {
        r = r.with("cache-control", "public,max-age=31536000,immutable");
    }
    if h("if-none-match").is_some_and(|v| v.trim() == "*" || v.split(',').any(|t| t.trim().trim_start_matches("W/") == etag)) {
        return Some(r.status(304));
    }
    r.headers.insert("accept-ranges", HeaderValue::from_static("bytes"));
    if let Some(t) = asset.file.rfind('.').and_then(|i| site.kostra.mime.get(&asset.file[i..])) {
        r = r.with("content-type", &if t == "text/html" { format!("{t};charset=utf-8") } else { t.clone() });
    }
    if let Some((ext, _)) = how {
        r = r.with("content-encoding", if ext == "gz" { "gzip" } else { "br" });
    }
    let (mut start, mut len) = (0, size);
    if let Some(range) = h("range").filter(|_| method == Method::GET && h("if-range").is_none_or(|i| i == etag)) {
        match part(range, size) {
            Part::All => {}
            Part::Of(from, to) => {
                (start, len) = (from, to - from + 1);
                r = r.status(206).with("content-range", &format!("bytes {from}-{to}/{size}"));
            }
            Part::Outside => return Some(Resp::new(416).with("content-range", &format!("bytes */{size}"))),
        }
    }
    if method == Method::HEAD {
        r.headers.insert("content-length", len.into());
        return Some(r);
    }
    Some(r.file(&site.dir.join(name), start, len).unwrap_or_else(|_| Resp::text(404, "Not found")))
}
/// The compressed variant the browser likes best.
fn encoding(accept: &str, a: &Asset) -> Option<(&'static str, u64)> {
    let weight = |coding: &str| {
        let of = |name: &str| accept.split(',').rev().find_map(|p| {
            let mut p = p.split(';');
            (p.next()?.trim().eq_ignore_ascii_case(name)).then(|| p.filter_map(|q| q.split_once('=')).find(|(k, _)| k.trim().eq_ignore_ascii_case("q")).map_or(1.0, |(_, v)| v.trim().parse().unwrap_or(0.0)))
        });
        of(coding).or_else(|| of("*")).unwrap_or(0.0)
    };
    let br = a.br.map_or(0.0, |_| weight("br"));
    if a.gz.is_some() && weight("gzip") > br { a.gz.map(|n| ("gz", n)) } else if br > 0.0 { a.br.map(|n| ("br", n)) } else { None }
}
pub enum Part {
    All,
    /// from, to (with it)
    Of(u64, u64),
    Outside,
}
/// `Range: bytes=…` of something this long.
pub fn part(range: &str, size: u64) -> Part {
    let Some(m) = re!(r"^bytes=(\d*)-(\d*)$").find(range) else { return Part::All };
    let (from, to) = (m.get(1).parse::<u64>().ok(), m.get(2).parse::<u64>().ok());
    let (from, to) = match (from, to) {
        (None, None) => return Part::All,
        (Some(f), t) => (f, t.unwrap_or(u64::MAX).min(size.saturating_sub(1))),
        (None, Some(last)) => (size.saturating_sub(last), size.saturating_sub(1)),
    };
    if from >= size || from > to { Part::Outside } else { Part::Of(from, to) }
}

/// The body as hyper sends it.
struct Sent(Body);
impl hyper::body::Body for Sent {
    type Data = Bytes;
    type Error = Infallible;
    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, Infallible>>> {
        match &mut self.0 {
            Body::Empty => Poll::Ready(None),
            Body::Full(b) => {
                let b = std::mem::take(b);
                self.0 = Body::Empty;
                Poll::Ready(Some(Ok(Frame::data(b))))
            }
            Body::Stream(s) => Stream::poll_next(s.as_mut(), cx).map(|b| b.map(|b| Ok(Frame::data(b)))),
        }
    }
    fn is_end_stream(&self) -> bool {
        matches!(self.0, Body::Empty)
    }
    fn size_hint(&self) -> SizeHint {
        match &self.0 {
            Body::Empty => SizeHint::with_exact(0),
            Body::Full(b) => SizeHint::with_exact(b.len() as u64),
            Body::Stream(_) => SizeHint::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parts_of_a_file() {
        assert!(matches!(part("bytes=0-9", 5), Part::Of(0, 4)));
        assert!(matches!(part("bytes=-2", 5), Part::Of(3, 4)));
        assert!(matches!(part("bytes=5-", 5), Part::Outside));
        assert!(matches!(part("bytes=-", 5), Part::All));
        assert_eq!(bytes_of("55M"), 55 << 20);
    }
}
