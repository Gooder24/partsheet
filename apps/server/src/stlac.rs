//! Pages and data leave the server compressed. The proxy in front (Cloudflare) would do it too, but a third worse, and a
//! phone on a weak signal waits for every kilobyte.
use std::io::Write;

use hyper::Method;

use crate::ev::{Body, Ev, Resp, aside, latin};
use crate::re;

/// under this a compressed answer is hardly smaller
const SMALL: usize = 1024;
/// over this it is compressed aside, so others need not wait for it
const LONG: usize = 64 * 1024;

pub fn br(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(body.len() / 4);
    let params = brotli::enc::BrotliEncoderParams { quality: 5, size_hint: body.len(), ..Default::default() };
    let mut w = brotli::CompressorWriter::with_params(&mut out, 4096, &params);
    w.write_all(body).expect("memory");
    drop(w);
    out
}
pub fn gz(body: &[u8]) -> Vec<u8> {
    let mut w = flate2::write::GzEncoder::new(Vec::with_capacity(body.len() / 4), flate2::Compression::default());
    w.write_all(body).expect("memory");
    w.finish().expect("memory")
}

/// The answer compressed as the browser asks for it; one that is short, not a text or already compressed stays as it is.
pub async fn stlac(ev: &Ev, mut res: Resp) -> Resp {
    let wants = ev.header("accept-encoding").unwrap_or("");
    let how = if re!(r"\bbr\b").test(wants) { br } else if re!(r"\bgzip\b").test(wants) { gz } else { return res };
    let name = if re!(r"\bbr\b").test(wants) { "br" } else { "gzip" };
    let kind = res.headers.get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("");
    // not a live stream (text/event-stream: a plátno's state, the import), it never ends
    if ev.method == Method::HEAD || res.headers.contains_key("content-encoding") || res.headers.contains_key("content-range") || !re!(r"^(text\/(?!event-stream)|application\/(json|manifest\+json))").test(kind) {
        return res;
    }
    let Body::Full(body) = &res.body else { return res };
    let body = body.clone();
    res.headers.append("vary", latin("accept-encoding"));
    if body.len() < SMALL {
        return res;
    }
    let small = if body.len() > LONG { aside(move || how(&body)).await } else { how(&body) };
    res.headers.insert("content-encoding", latin(name));
    res.headers.insert("content-length", small.len().into());
    res.body = Body::Full(small.into());
    res
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    #[test]
    fn comes_back_as_it_was() {
        let text = "Pán je môj pastier. ".repeat(500).into_bytes();
        let mut back = vec![];
        brotli::Decompressor::new(&super::br(&text)[..], 4096).read_to_end(&mut back).unwrap();
        assert!(back == text && super::br(&text).len() < 200);
        back.clear();
        flate2::read::GzDecoder::new(&super::gz(&text)[..]).read_to_end(&mut back).unwrap();
        assert!(back == text);
    }
}
