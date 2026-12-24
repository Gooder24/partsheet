//! What a route gets (`Ev`, `Form`) and gives (`Load`, `Action`, `Answer`).
use std::cell::{Cell, OnceCell, RefCell};
use std::pin::Pin;
use std::rc::Rc;
use std::time::Duration;

use bytes::Bytes;
use futures_util::Stream;
use hyper::HeaderMap;
use hyper::header::{HeaderName, HeaderValue};
use serde_json::{Value, json};
use url::Url;

use crate::auth::User;
use crate::{js, stop};

/// Leaves the route early. Any other error (`?` on a Result) is a 500 and goes to the log, as a panic does.
#[derive(Debug, Clone, PartialEq)]
pub enum Stop {
    Redirect(u16, String),
    Error(u16, String),
    Broken(String),
}
impl<E: std::error::Error> From<E> for Stop {
    fn from(e: E) -> Stop {
        Stop::Broken(e.to_string())
    }
}
/// `redirect(303, '/…')`: `return redirect(303, to)`. Never to another site ("//evil.test" is one), a 500 instead.
pub fn redirect<T>(status: u16, to: impl Into<String>) -> Result<T, Stop> {
    let to = to.into();
    let here = url::Url::parse("https://here.invalid").expect("a url");
    match here.join(&to) {
        Ok(u) if u.origin() == here.origin() => Err(Stop::Redirect(status, to)),
        _ => Err(Stop::Broken(format!("a redirect to another site: {to:?}"))),
    }
}
/// `error(404, 'Takú pieseň nemáme.')`: `return error(404, …)`.
pub fn error<T>(status: u16, message: impl Into<String>) -> Result<T, Stop> {
    Err(Stop::Error(status, message.into()))
}

/// A load's data: an object. Leave a key out where the TypeScript gave undefined.
pub type Load = Result<Value, Stop>;
pub enum Done {
    /// the action went through; most redirect instead
    Ok(Option<Value>),
    /// `fail(400, { … })`
    Fail(u16, Value),
}
pub type Action = Result<Done, Stop>;
pub type Answer = Result<Resp, Stop>;
pub fn fail(status: u16, data: Value) -> Action {
    Ok(Done::Fail(status, data))
}

/// What a load looked at, so the browser knows when to load again. Reading through the methods below notes it.
#[derive(Default)]
pub struct Uses {
    search: RefCell<Vec<String>>,
    params: RefCell<Vec<&'static str>>,
    url: Cell<bool>,
}

pub struct Ev {
    pub method: hyper::Method,
    pub headers: HeaderMap,
    pub user: Option<User>,
    pub body: Bytes,
    pub(crate) url: Url,
    pub(crate) params: Vec<(&'static str, String)>,
    pub(crate) uses: Uses,
    pub(crate) out: RefCell<HeaderMap>,
    /// name, value, the whole header
    pub(crate) cookies: RefCell<Vec<(String, String, String)>>,
    form: OnceCell<Form>,
}

impl Ev {
    pub fn new(method: hyper::Method, url: Url, headers: HeaderMap, body: Bytes) -> Ev {
        Ev { method, headers, user: None, body, url, params: vec![], uses: Uses::default(), out: RefCell::default(), cookies: RefCell::default(), form: OnceCell::new() }
    }

    // ---- the address ----

    fn param(&self, name: &'static str) -> &str {
        let mut u = self.uses.params.borrow_mut();
        if !u.contains(&name) {
            u.push(name);
        }
        self.params.iter().find(|p| p.0 == name).map_or("", |p| &p.1)
    }
    /// `params.id`, already a number
    pub fn id(&self) -> i64 {
        js::number(self.param("id")) as i64
    }
    /// `params.mode`: lyrics, chords or notes
    pub fn mode(&self) -> &str {
        self.param("mode")
    }
    pub fn kod(&self) -> &str {
        self.param("kod")
    }
    pub fn subor(&self) -> &str {
        self.param("subor")
    }
    /// `url.searchParams.get(name)`
    pub fn q(&self, name: &str) -> Option<String> {
        let mut u = self.uses.search.borrow_mut();
        if !u.iter().any(|x| x == name) {
            u.push(name.into());
        }
        self.url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned())
    }
    /// `url`, for `pathname`, `search`, `href`, or going through every parameter
    pub fn url(&self) -> &Url {
        self.uses.url.set(true);
        &self.url
    }
    pub fn pathname(&self) -> &str {
        self.url().path()
    }
    /// `url.search`: "" or "?…"
    pub fn search(&self) -> String {
        self.url().query().filter(|q| !q.is_empty()).map_or(String::new(), |q| format!("?{q}"))
    }
    /// `url.origin`, `url.host` (a load may read these without depending on the address)
    pub fn origin(&self) -> String {
        self.url.origin().ascii_serialization()
    }
    pub fn host(&self) -> String {
        self.url.port().map_or_else(|| self.url.host_str().unwrap_or("").into(), |p| format!("{}:{p}", self.url.host_str().unwrap_or("")))
    }
    pub fn https(&self) -> bool {
        self.url.scheme() == "https"
    }
    /// Where to sign in and come back from: `/prihlasenie?spat=<this pathname>`
    pub fn sign_in(&self) -> Stop {
        Stop::Redirect(303, format!("/prihlasenie?spat={}", js::encode_uri_component(self.pathname())))
    }
    /// The signed-in user, or off to sign in and back here.
    pub fn signed(&self) -> Result<&User, Stop> {
        self.user.as_ref().ok_or_else(|| self.sign_in())
    }

    // ---- headers, cookies ----

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).and_then(|v| v.to_str().ok())
    }
    /// `setHeaders`
    pub fn set_header(&self, name: &'static str, value: &str) {
        self.out.borrow_mut().insert(HeaderName::from_static(name), latin(value));
    }
    pub fn cookie(&self, name: &str) -> Option<String> {
        if let Some((_, v, _)) = self.cookies.borrow().iter().find(|c| c.0 == name) {
            return (!v.is_empty()).then(|| v.clone());
        }
        // latin1, as Node reads headers: an odd byte in one cookie does not lose the others
        let all: Vec<String> = self.headers.get_all("cookie").iter().map(|v| v.as_bytes().iter().map(|&b| b as char).collect()).collect();
        all.iter().flat_map(|h| h.split(';')).filter_map(|p| p.split_once('=')).find(|(k, _)| k.trim() == name).map(|(_, v)| {
            let v = v.trim();
            let v = v.strip_prefix('"').and_then(|v| v.strip_suffix('"')).unwrap_or(v);
            js::decode_uri_component(v).unwrap_or_else(|| v.into())
        })
    }
    /// An HttpOnly, SameSite=Lax cookie for the whole site, Secure on https. An empty value with max_age 0 deletes it.
    pub fn set_cookie(&self, name: &str, value: &str, max_age: i64) {
        let whole = format!("{name}={}; Max-Age={max_age}; Path=/; HttpOnly{}; SameSite=Lax", js::encode_uri_component(value), if self.https() { "; Secure" } else { "" });
        let mut all = self.cookies.borrow_mut();
        all.retain(|c| c.0 != name);
        all.push((name.into(), value.into(), whole));
    }

    // ---- the body ----

    /// `await request.formData()`
    pub fn form(&self) -> Result<&Form, Stop> {
        if self.form.get().is_none() {
            let f = Form::read(self.header("content-type").unwrap_or(""), &self.body).ok_or(Stop::Broken("the body is not a form".into()))?;
            let _ = self.form.set(f);
        }
        Ok(self.form.get().unwrap())
    }

    /// `serialize_uses`, and forgets it for the next load.
    pub(crate) fn take_uses(&self) -> Value {
        let (s, p, u) = (self.uses.search.take(), self.uses.params.take(), self.uses.url.take());
        let mut o = serde_json::Map::new();
        if !s.is_empty() {
            o.insert("search_params".into(), json!(s));
        }
        if !p.is_empty() {
            o.insert("params".into(), json!(p));
        }
        if u {
            o.insert("url".into(), json!(1));
        }
        Value::Object(o)
    }
}

/// A header value; a character outside latin1 cannot be in one.
pub fn latin(value: &str) -> HeaderValue {
    HeaderValue::from_bytes(value.as_bytes()).unwrap_or_else(|_| panic!("header {value:?}"))
}

// ---- forms ----

#[derive(Clone)]
pub struct File {
    pub name: String,
    /// as the browser says it, in small letters; "text/plain" when it does not say
    pub kind: String,
    pub data: Bytes,
}
pub enum Entry {
    Text(String),
    File(File),
}
#[derive(Default)]
pub struct Form(pub Vec<(String, Entry)>);

impl Form {
    fn read(kind: &str, body: &Bytes) -> Option<Form> {
        let what = kind.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
        if what == "application/x-www-form-urlencoded" {
            return Some(Form(url::form_urlencoded::parse(body).map(|(k, v)| (k.into_owned(), Entry::Text(v.into_owned()))).collect()));
        }
        if what != "multipart/form-data" {
            return None;
        }
        let edge = kind.split(';').skip(1).find_map(|p| p.trim().split_once('=').filter(|(k, _)| k.eq_ignore_ascii_case("boundary")).map(|(_, v)| v.trim_matches('"')))?;
        let edge = format!("--{edge}");
        let mut at = find(body, edge.as_bytes(), 0)? + edge.len();
        let mut out = vec![];
        while !body[at..].starts_with(b"--") {
            let head = find(body, b"\r\n", at)? + 2;
            // a part may have no header at all, then the blank line follows at once
            let end = find(body, b"\r\n\r\n", head - 2)?;
            let data = end + 4;
            let next = find(body, format!("\r\n{edge}").as_bytes(), data - 2)?;
            let (mut name, mut file, mut kind) = (None, None, "text/plain".to_string());
            for line in String::from_utf8_lossy(&body[head.min(end)..end]).split("\r\n") {
                let Some((k, v)) = line.split_once(':') else { continue };
                if k.eq_ignore_ascii_case("content-disposition") {
                    name = quoted(v, "name");
                    file = quoted(v, "filename");
                } else if k.eq_ignore_ascii_case("content-type") {
                    kind = v.trim().to_ascii_lowercase();
                }
            }
            let value = body.slice(data.min(next)..next);
            out.push((name?, match file {
                Some(name) => Entry::File(File { name, kind, data: value }),
                None => Entry::Text(String::from_utf8_lossy(&value).into_owned()),
            }));
            at = next + 2 + edge.len();
        }
        Some(Form(out))
    }
    pub fn entry(&self, name: &str) -> Option<&Entry> {
        self.0.iter().find(|e| e.0 == name).map(|e| &e.1)
    }
    pub fn has(&self, name: &str) -> bool {
        self.entry(name).is_some()
    }
    /// `form.get(name)` when it is a text
    pub fn get(&self, name: &str) -> Option<&str> {
        match self.entry(name) {
            Some(Entry::Text(t)) => Some(t),
            _ => None,
        }
    }
    /// `String(form.get(name) ?? '')`
    pub fn text(&self, name: &str) -> &str {
        self.entry(name).map_or("", as_text)
    }
    /// `form.getAll(name).map(String)`
    pub fn texts<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.0.iter().filter(move |e| e.0 == name).map(|e| as_text(&e.1))
    }
    pub fn file<'a>(&'a self, name: &'a str) -> Option<&'a File> {
        self.files(name).next()
    }
    pub fn files<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a File> + 'a {
        self.0.iter().filter(move |e| e.0 == name).filter_map(|e| if let Entry::File(f) = &e.1 { Some(f) } else { None })
    }
    /// A form of texts, for tests.
    pub fn of(pairs: &[(&str, &str)]) -> Form {
        Form(pairs.iter().map(|(k, v)| (k.to_string(), Entry::Text(v.to_string()))).collect())
    }
}
fn as_text(e: &Entry) -> &str {
    match e {
        Entry::Text(t) => t,
        Entry::File(_) => "[object File]",
    }
}
fn find(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    let mut at = from;
    while at + needle.len() <= hay.len() {
        at += hay[at..].iter().position(|b| *b == needle[0])?;
        if hay[at..].starts_with(needle) {
            return Some(at);
        }
        at += 1;
    }
    None
}
/// name="…" of a Content-Disposition; browsers write a quote and a line break in it as %22, %0D, %0A
fn quoted(v: &str, key: &str) -> Option<String> {
    v.split(';').skip(1).position(|p| p.trim_start().starts_with(&format!("{key}=")))?;
    let at = v.find(&format!("; {key}=\"")).map(|i| i + key.len() + 4).or_else(|| v.find(&format!(";{key}=\"")).map(|i| i + key.len() + 3))?;
    let end = v[at..].find('"')? + at;
    Some(v[at..end].replace("%0A", "\n").replace("%0D", "\r").replace("%22", "\""))
}

// ---- answers ----

pub enum Body {
    Empty,
    Full(Bytes),
    /// goes on until the stream ends; it is dropped when the browser leaves
    Stream(Pin<Box<dyn Stream<Item = Bytes>>>),
}
pub struct Resp {
    pub status: u16,
    pub headers: HeaderMap,
    pub body: Body,
}
impl Resp {
    pub fn new(status: u16) -> Resp {
        Resp { status, headers: HeaderMap::new(), body: Body::Empty }
    }
    /// `text(body, { status })`: has no content-type
    pub fn text(status: u16, body: impl Into<Bytes>) -> Resp {
        let body = body.into();
        let mut r = Resp::new(status);
        r.headers.insert("content-length", body.len().into());
        r.body = Body::Full(body);
        r
    }
    /// `json(value)`
    pub fn json<T: serde::Serialize + ?Sized>(v: &T) -> Resp {
        Resp::text(200, js::stringify(v)).with("content-type", "application/json")
    }
    pub fn with(mut self, name: &'static str, value: &str) -> Resp {
        self.headers.insert(name, latin(value));
        self
    }
    pub fn status(mut self, status: u16) -> Resp {
        self.status = status;
        self
    }
    /// A live stream of events; what `s` gives is sent as it is ("data: …\n\n").
    pub fn events(kind: &str, s: impl Stream<Item = Bytes> + 'static) -> Resp {
        let mut r = Resp::new(200).with("content-type", kind).with("x-accel-buffering", "no");
        r.body = Body::Stream(Box::pin(s));
        r
    }
    /// A part of a file, read as it is sent.
    pub fn file(mut self, path: &std::path::Path, start: u64, len: u64) -> Result<Resp, Stop> {
        use std::io::{Read, Seek, SeekFrom};
        let mut f = std::fs::File::open(path)?;
        f.seek(SeekFrom::Start(start))?;
        self.headers.insert("content-length", len.into());
        self.body = Body::Stream(Box::pin(futures_util::stream::unfold((f, len), |(mut f, left)| async move {
            if left == 0 {
                return None;
            }
            let mut b = vec![0; left.min(64 * 1024) as usize];
            let n = f.read(&mut b).ok().filter(|n| *n > 0)?;
            b.truncate(n);
            Some((Bytes::from(b), (f, left - n as u64)))
        })));
        Ok(self)
    }
}

/// Waits, as `setTimeout`.
pub async fn sleep(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}
/// Runs work that waits for the network or the disk aside, so the server answers others meanwhile.
pub async fn aside<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    match tokio::task::spawn_blocking(f).await {
        Ok(v) => v,
        Err(e) => stop!(e),
    }
}
/// Leaves work running after the answer.
pub fn later(f: impl Future<Output = ()> + 'static) {
    tokio::task::spawn_local(f);
}
/// The future of a route that waits: `Act::Later(|ev| soon(async move { … }))`.
pub type Soon<T> = Pin<Box<dyn Future<Output = T>>>;
pub fn soon<T>(f: impl Future<Output = T> + 'static) -> Soon<T> {
    Box::pin(f)
}

// ---- the table of routes ----

pub enum Act {
    Now(fn(&Ev, &Form) -> Action),
    Later(fn(Rc<Ev>) -> Soon<Action>),
}
pub enum End {
    Now(fn(&Ev) -> Answer),
    Later(fn(Rc<Ev>) -> Soon<Answer>),
}
/// A page, `+page.svelte` with its `+page.server.ts`. `id` is SvelteKit's: "/[mode=song]/song/[id=id]".
pub struct Page {
    pub id: &'static str,
    /// the <title>, from the load's data
    pub title: fn(&Value) -> String,
    pub load: Option<fn(&Ev) -> Load>,
    /// `default` is the one without a name
    pub actions: &'static [(&'static str, Act)],
}
/// `+server.ts`
pub struct Endpoint {
    pub id: &'static str,
    pub get: Option<End>,
    pub post: Option<End>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_form_with_a_file() {
        let body = Bytes::from("--X\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\nahoj\r\nsvet\r\n--X\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a;b%22.txt\"\r\nContent-Type: text/plain\r\n\r\n\r\n--X\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\n\r\n--X--\r\n");
        let f = Form::read("multipart/form-data; boundary=X", &body).unwrap();
        assert_eq!(f.texts("text").collect::<Vec<_>>(), ["ahoj\r\nsvet", ""]);
        let file = f.file("file").unwrap();
        assert_eq!((file.name.as_str(), file.kind.as_str(), file.data.len()), ("a;b\".txt", "text/plain", 0));
        assert_eq!(f.text("file"), "[object File]");
    }

    #[test]
    fn cookies_and_what_a_load_looked_at() {
        let mut h = HeaderMap::new();
        h.insert("cookie", "a=1; mode=chords; hide=%C4%8D".parse().unwrap());
        let ev = Ev::new(hyper::Method::GET, Url::parse("https://x.sk:81/a?q=1&q=2").unwrap(), h, Bytes::new());
        assert_eq!((ev.cookie("mode"), ev.cookie("hide"), ev.cookie("b")), (Some("chords".into()), Some("č".into()), None));
        assert_eq!((ev.q("q"), ev.q("z"), ev.host()), (Some("1".into()), None, "x.sk:81".into()));
        ev.search();
        assert_eq!(ev.take_uses(), json!({ "search_params": ["q", "z"], "url": 1 }));
        ev.set_cookie("ps_session", "", 0);
        assert_eq!(ev.cookies.borrow()[0].2, "ps_session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax");
    }
}
