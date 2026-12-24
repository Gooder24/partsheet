//! What SvelteKit's server did: finds the route, runs its load or action and answers with a page, with its data
//! (`/__data.json`) or with the action's result. The pages themselves stay in Svelte and are drawn by the browser: the
//! server sends the page's head, its code and its data, and an empty body (see README.md).
use std::collections::HashMap;
use std::panic::AssertUnwindSafe;
use std::rc::Rc;

use futures_util::FutureExt;
use hyper::{HeaderMap, Method};
use serde::Deserialize;
use serde_json::{Value, json};
use url::Url;

use crate::ev::{Act, Done, End, Ev, Page, Resp, Stop, latin};
use crate::{auth, data, js, modes, re, routes, songs, stlac, zoznam};

// ---- what is known of the built page (kostra.mjs) ----

#[derive(Deserialize)]
pub struct Kostra {
    pub version: String,
    global: String,
    start: String,
    app: String,
    imports: Vec<String>,
    stylesheets: Vec<String>,
    nodes: Vec<Node>,
    routes: HashMap<String, Vec<usize>>,
    pub files: Vec<(String, Asset)>,
    pub mime: HashMap<String, String>,
}
#[derive(Deserialize)]
struct Node {
    imports: Vec<String>,
    stylesheets: Vec<String>,
}
#[derive(Deserialize, Clone)]
pub struct Asset {
    pub file: String,
    pub size: u64,
    pub etag: String,
    pub gz: Option<u64>,
    pub br: Option<u64>,
}

// ---- finding the route ----

enum Found {
    Page(&'static Page),
    End(&'static crate::ev::Endpoint),
    /// /platno: a browser opens the page, a screen asks for a code
    Both(&'static Page, &'static crate::ev::Endpoint),
}

/// The route of a decoded path and its params. A fixed word goes before a param.
fn find(path: &str) -> Option<(Found, Vec<(&'static str, String)>)> {
    let path = if path.len() > 1 { path.strip_suffix('/').unwrap_or(path) } else { path };
    let mut best: Option<(&'static str, Vec<(&'static str, String)>)> = None;
    for id in routes::pages().map(|p| p.id).chain(routes::endpoints().map(|e| e.id)) {
        if let Some(p) = matches(id, path) {
            if best.as_ref().is_none_or(|b| p.len() < b.1.len()) {
                best = Some((id, p));
            }
        }
    }
    let (id, params) = best?;
    let page = routes::pages().find(|p| p.id == id);
    let end = routes::endpoints().find(|e| e.id == id);
    Some((match (page, end) {
        (Some(p), Some(e)) => Found::Both(p, e),
        (Some(p), None) => Found::Page(p),
        (None, Some(e)) => Found::End(e),
        (None, None) => unreachable!(),
    }, params))
}
fn matches(id: &'static str, path: &str) -> Option<Vec<(&'static str, String)>> {
    let (mut a, mut b) = (id.split('/'), path.split('/'));
    let mut params = vec![];
    loop {
        match (a.next(), b.next()) {
            (None, None) => return Some(params),
            (Some(want), Some(have)) => match want.strip_prefix('[').and_then(|w| w.strip_suffix(']')) {
                None if want == have => {}
                Some(p) if !have.is_empty() => {
                    let (name, kind) = p.split_once('=').unwrap_or((p, ""));
                    let ok = match kind {
                        "song" => modes::is_song_mode(have),
                        "id" => have.bytes().all(|b| b.is_ascii_digit()),
                        _ => true,
                    };
                    if !ok {
                        return None;
                    }
                    // decode_params
                    params.push((name, js::decode_uri_component(have).unwrap_or_else(|| have.into())));
                }
                _ => return None,
            },
            _ => return None,
        }
    }
}

// ---- one request ----

/// Runs a route's code; a panic in it is this request's 500.
async fn guard<T>(f: impl Future<Output = Result<T, Stop>>) -> Result<T, Stop> {
    match AssertUnwindSafe(f).catch_unwind().await {
        Ok(Err(Stop::Broken(why))) => {
            eprintln!("{why}");
            Err(Stop::Broken(why))
        }
        Ok(r) => r,
        Err(_) => Err(Stop::Broken("panic".into())),
    }
}
/// The error the browser is told: what went wrong inside stays in the log.
fn told(stop: Stop) -> (u16, String) {
    match stop {
        Stop::Error(s, m) => (s, m),
        _ => (500, "Internal Error".into()),
    }
}
/// Which of the types an Accept header likes best, the earlier one at a tie.
fn negotiate<'a>(accept: &str, types: &[&'a str]) -> Option<&'a str> {
    let mut parts: Vec<(&str, &str, f64)> = accept.split(',').filter_map(|p| {
        let m = re!(r"^[ \t]*([^/ \t]+)\/([^; \t]+)[ \t]*(?:;[ \t]*q=([0-9.]+))?").find(p)?;
        Some((m.at(1)?, m.at(2)?, m.at(3).map_or(1.0, js::number)))
    }).collect();
    parts.sort_by(|a, b| b.2.total_cmp(&a.2).then((a.1 == "*").cmp(&(b.1 == "*"))).then((a.0 == "*").cmp(&(b.0 == "*"))));
    let (mut best, mut at) = (None, usize::MAX);
    for t in types {
        let (kind, sub) = t.split_once('/').unwrap_or((t, ""));
        if let Some(i) = parts.iter().position(|p| (p.0 == kind || p.0 == "*") && (p.1 == sub || p.1 == "*")) {
            if i < at {
                (best, at) = (Some(*t), i);
            }
        }
    }
    best
}

const NOT_PAGES: [&str; 17] = ["audio", "audioworklet", "font", "image", "json", "manifest", "paintworklet", "report", "script", "serviceworker", "sharedworker", "style", "track", "video", "webidentity", "worker", "xslt"];

struct Asked {
    is_data: bool,
    /// which loads the browser wants again, all without the parameter
    wanted: Option<Vec<bool>>,
}

/// The answer to a request that is not a file of the page, not yet compressed.
pub async fn answer(k: &Kostra, mut ev: Ev) -> Resp {
    // a form from another site: only a browser there would send it, with the visitor's cookie
    let kind = ev.header("content-type").map(|c| c.split(';').next().unwrap_or("").trim().to_ascii_lowercase());
    let simple = kind.as_deref().is_none_or(|k| ["", "application/x-www-form-urlencoded", "multipart/form-data", "text/plain", "text/ping", "application/x-sveltekit-formdata"].contains(&k));
    if simple && [Method::POST, Method::PUT, Method::PATCH, Method::DELETE].contains(&ev.method) && ev.header("origin") != Some(&ev.origin()) {
        let message = format!("Cross-site {} form submissions are forbidden", ev.method);
        return if ev.header("accept") == Some("application/json") { Resp::json(&json!({ "message": message })).status(403) } else { Resp::text(403, message) };
    }
    let mut asked = Asked { is_data: false, wanted: None };
    if let Some(p) = ev.url.path().strip_suffix("/__data.json") {
        asked.is_data = true;
        let slash = ev.url.query_pairs().any(|(k, v)| k == "x-sveltekit-trailing-slash" && v == "1");
        let path = if slash || p.is_empty() { format!("{p}/") } else { p.to_string() };
        ev.url.set_path(&path);
        let mut rest: Vec<(String, String)> = vec![];
        for (k, v) in ev.url.query_pairs() {
            match &*k {
                "x-sveltekit-invalidated" => _ = asked.wanted.get_or_insert_with(|| v.chars().map(|c| c == '1').collect()),
                "x-sveltekit-trailing-slash" => {}
                _ => rest.push((k.into_owned(), v.into_owned())),
            }
        }
        if ev.url.query().is_some() {
            ev.url.set_query(None);
            if !rest.is_empty() {
                ev.url.query_pairs_mut().extend_pairs(rest);
            }
        }
    }
    if let Some((key, _)) = ev.url.query_pairs().find(|(k, _)| k.starts_with("x-sveltekit-")) {
        return Resp::text(400, format!("Cannot use reserved query parameter \"{key}\""));
    }
    let path = ev.url.path().to_string();
    let decoded = path.split("%25").map(js::decode_uri).collect::<Option<Vec<_>>>().map(|p| p.join("%25"));
    let mut route = None;
    if let Some(decoded) = &decoded {
        if decoded.starts_with("/_app") {
            return Resp::text(404, "Not found").with("cache-control", "public, max-age=0, must-revalidate");
        }
        if let Some((r, params)) = find(decoded) {
            ev.params = params;
            route = Some(r);
        }
        if route.is_some() && !asked.is_data && path.len() > 1 && path.ends_with('/') {
            let last = path.trim_end_matches('/').rsplit('/').next().unwrap_or("");
            let to = format!("../{last}{}", ev.url.query().filter(|q| !q.is_empty()).map_or(String::new(), |q| format!("?{q}")));
            return Resp::new(308).with("x-sveltekit-normalize", "1").with("location", &to);
        }
    }
    hook(k, ev, asked, route, decoded.is_some()).await
}

/// hooks.server.ts
async fn hook(k: &Kostra, mut ev: Ev, asked: Asked, route: Option<Found>, readable: bool) -> Resp {
    // behind a proxy (Cloudflare Tunnel, Caddy) plain http still gets through, and it would drop the Secure cookie
    let moved = if ev.https() && ev.header("x-forwarded-proto") == Some("http") {
        Some((301, ev.url.as_str().to_string()))
    } else if ev.url.path() == "/text" || ev.url.path().starts_with("/text/") {
        // Texty once lived at /text; phones still have that address in the home screen app and in an old service worker
        Some((308, format!("/lyrics{}{}", &ev.url.path()[5..], ev.search())))
    } else {
        None
    };
    if let Some((status, to)) = moved {
        return if asked.is_data { data_json(k, &json!({ "type": "redirect", "status": status, "location": to })) } else { Resp::new(status).with("location", &to) };
    }
    ev.user = auth::user_of(ev.cookie(auth::COOKIE).as_deref());
    // the last mode you opened is where / takes you next time
    let seg = ev.url.path().split('/').nth(1).unwrap_or("").to_string();
    if modes::is_mode(&seg) && ev.cookie("mode").as_deref() != Some(&seg) {
        ev.set_cookie("mode", &seg, 60 * 60 * 24 * 365);
    }
    // someone who sees a private song never gets a 304: the browser would hand the phone its stored copy from before
    // the song went private, without the x-partsheet-private below
    let sees = songs::sees_private(ev.user.as_ref());
    if sees {
        ev.headers.remove("if-none-match");
    }
    let ev = Rc::new(ev);
    let negotiated = matches!(route, Some(Found::Both(..))) && (ev.method == Method::GET || ev.method == Method::HEAD);
    let mut res = match resolve(k, &ev, &asked, route, readable).await {
        Ok(r) => r,
        Err(Stop::Redirect(status, to)) if asked.is_data => data_json(k, &json!({ "type": "redirect", "status": status, "location": to })),
        Err(Stop::Redirect(status, to)) => Resp::new(status).with("location", &to),
        Err(e) => {
            let (status, message) = told(e);
            if asked.is_data || negotiate(ev.header("accept").filter(|a| !a.is_empty()).unwrap_or("text/html"), &["application/json", "text/html"]) == Some("application/json") {
                Resp::json(&json!({ "status": status, "message": message })).status(status)
            } else {
                static_error(status, &message)
            }
        }
    };
    for (name, value) in ev.out.take() {
        res.headers.insert(name.unwrap(), value);
    }
    if negotiated {
        res.headers.append("vary", latin("Accept"));
    }
    for (_, _, whole) in ev.cookies.take() {
        res.headers.append("set-cookie", latin(&whole));
    }
    // a page with a private song, its own or named among others, says x-partsheet-private: the phone keeps no copy of it
    // (service-worker/index.ts)
    // and the browser does not store it either, so it cannot come back as a 304 later
    if sees && !res.headers.contains_key("x-partsheet-private") && re!(r"^\/(chords|lyrics|notes)(\/__data\.json)?$|^\/(library|search)\.json$").test(ev.url.path()) {
        res.headers.insert("x-partsheet-private", latin("1"));
    }
    if res.headers.contains_key("x-partsheet-private") {
        res.headers.insert("cache-control", latin("private, no-store"));
    }
    // XP this request earned: the page says so once and deletes the cookie (lib/zisk.svelte.ts)
    if let (Some(user), true) = (&ev.user, ev.method == Method::POST) {
        let zisky = zoznam::vyber_zisky(&user.username);
        if !zisky.is_empty() {
            let v = js::encode_uri_component(&js::stringify(&zisky));
            res.headers.append("set-cookie", latin(&format!("ps_xp={v}; Path=/; Max-Age=60; SameSite=Lax{}", if ev.https() { "; Secure" } else { "" })));
        }
    }
    let res = stlac::stlac(&ev, res).await;
    // respond with 304 if etag matches
    let etag = res.headers.get("etag").filter(|_| res.status == 200);
    if etag.is_some() && ev.header("if-none-match").map(|v| v.strip_prefix("W/").unwrap_or(v).as_bytes()) == etag.map(|e| e.as_bytes()) {
        let mut r = Resp::new(304);
        for name in ["etag", "cache-control", "content-location", "expires", "vary", "set-cookie"] {
            for v in res.headers.get_all(name) {
                r.headers.append(name, v.clone());
            }
        }
        return r;
    }
    res
}

async fn resolve(k: &Kostra, ev: &Rc<Ev>, asked: &Asked, route: Option<Found>, readable: bool) -> Result<Resp, Stop> {
    if !readable {
        return if asked.is_data { Err(Stop::Error(400, "Malformed URI".into())) } else { Ok(error_page(k, ev, 400, "Malformed URI")) };
    }
    let Some(route) = route else {
        if asked.is_data {
            return if asked.wanted.as_deref() == Some(&[true]) { Ok(data_json_text(k, &format!("{{\"type\":\"data\",\"nodes\":[{}]}}\n", layout_node(ev)))) } else { Err(Stop::Error(404, "Not Found".into())) };
        }
        return Ok(if ev.header("sec-fetch-dest").is_some_and(|d| NOT_PAGES.contains(&d)) { Resp::text(404, "Not Found").with("vary", "Sec-Fetch-Dest") } else { error_page(k, ev, 404, "Not Found") });
    };
    let (page, end) = match route {
        Found::Page(p) => (Some(p), None),
        Found::End(e) => (None, Some(e)),
        Found::Both(p, e) => (Some(p), Some(e)),
    };
    if asked.is_data {
        return match page {
            Some(p) => page_data(k, ev, p, asked.wanted.as_deref()).await,
            None => Ok(Resp::new(404).with("x-sveltekit-version", &k.version)),
        };
    }
    let is_get = ev.method == Method::GET || ev.method == Method::HEAD;
    let is_post = ev.method == Method::POST;
    if let Some(e) = end {
        let pick = if is_get { e.get.as_ref() } else if is_post { e.post.as_ref() } else { None };
        let prefers = page.is_none() || !(is_get || is_post) || (!(is_post && ev.header("x-sveltekit-action") == Some("true")) && negotiate(ev.header("accept").unwrap_or("*/*"), &["*", "text/html"]) != Some("text/html"));
        if prefers && (page.is_none() || pick.is_some() || !(is_get || is_post)) {
            return match pick {
                Some(End::Now(f)) => guard(async { f(ev) }).await,
                Some(End::Later(f)) => guard(f(ev.clone())).await,
                None => {
                    let allow: Vec<_> = [(e.get.is_some(), "GET"), (e.post.is_some(), "POST"), (e.get.is_some(), "HEAD")].into_iter().filter(|a| a.0).map(|a| a.1).collect();
                    Ok(Resp::text(405, format!("{} method not allowed", ev.method)).with("allow", &allow.join(", ")))
                }
            };
        }
    }
    let page = page.expect("a route is a page or an endpoint");
    if is_get || is_post {
        return render(k, ev, page).await;
    }
    let mut allow = vec!["GET", "HEAD", "OPTIONS"];
    if !page.actions.is_empty() {
        allow.push("POST");
    }
    if ev.method == Method::OPTIONS {
        return Ok(Resp::new(204).with("allow", &allow.join(", ")));
    }
    allow.sort_by_key(|m| ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].iter().position(|x| x == m));
    Ok(Resp::text(405, format!("{} method not allowed", ev.method)).with("allow", &allow.join(", ")))
}

// ---- data ----

fn data_json_text(k: &Kostra, body: &str) -> Resp {
    Resp::text(200, body.to_string()).with("content-type", "application/json").with("cache-control", "private, no-store").with("x-sveltekit-version", &k.version)
}
fn data_json(k: &Kostra, v: &Value) -> Resp {
    data_json_text(k, &v.to_string())
}
/// +layout.server.ts: who is signed in, for the header; null for everyone else
fn layout(ev: &Ev) -> Value {
    json!({ "user": ev.user.as_ref().map(|u| json!({ "name": u.name })) })
}
fn layout_node(ev: &Ev) -> String {
    format!("{{\"type\":\"data\",\"data\":{},\"uses\":{{}}}}", data::stringify(&layout(ev)))
}

async fn page_data(k: &Kostra, ev: &Ev, page: &Page, wanted: Option<&[bool]>) -> Result<Resp, Stop> {
    let n = k.routes.get(page.id).map_or(2, Vec::len);
    let want = |i: usize| wanted.is_none_or(|w| w.get(i).copied().unwrap_or(false));
    let mut nodes = vec![];
    for i in 0..n {
        nodes.push(if !want(i) {
            r#"{"type":"skip"}"#.to_string()
        } else if i == 0 {
            layout_node(ev)
        } else if let (Some(load), true) = (page.load, i == n - 1) {
            match guard(async { load(ev) }).await {
                Ok(d) => format!("{{\"type\":\"data\",\"data\":{},\"uses\":{}}}", data::stringify(&d), ev.take_uses()),
                Err(e @ Stop::Redirect(..)) => return Err(e),
                Err(e) => {
                    let (status, message) = told(e);
                    json!({ "type": "error", "error": { "status": status, "message": message } }).to_string()
                }
            }
        } else {
            "null".to_string()
        });
    }
    Ok(data_json_text(k, &format!("{{\"type\":\"data\",\"nodes\":[{}]}}\n", nodes.join(","))))
}

// ---- actions ----

async fn run_action(ev: &Rc<Ev>, page: &Page) -> Result<Done, Stop> {
    if page.actions.is_empty() {
        ev.set_header("allow", "GET");
        return Err(Stop::Error(405, "Method Not Allowed".into()));
    }
    let name = ev.url.query_pairs().find_map(|(k, _)| k.strip_prefix('/').map(str::to_string)).unwrap_or_else(|| "default".into());
    if name == "default" && ev.url.query_pairs().any(|(k, _)| k == "/default") {
        return Err(Stop::Broken("the default action is not called by its name".into()));
    }
    let Some((_, act)) = page.actions.iter().find(|a| a.0 == name) else { return Err(Stop::Error(404, "Not Found".into())) };
    let kind = ev.header("content-type").unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if !["application/x-www-form-urlencoded", "multipart/form-data", "text/plain", "application/x-sveltekit-formdata"].contains(&kind.as_str()) {
        return Err(Stop::Error(415, "Unsupported Media Type".into()));
    }
    match act {
        Act::Now(f) => guard(async { f(ev, ev.form()?) }).await,
        Act::Later(f) => guard(f(ev.clone())).await,
    }
}
fn action_json(k: &Kostra, ev: &Ev, done: Result<Done, Stop>) -> Resp {
    let mut url: Url = ev.url.clone();
    if let Some(key) = ev.url.query_pairs().find(|(k, _)| k.starts_with('/')).map(|p| p.0.into_owned()) {
        let rest: Vec<_> = ev.url.query_pairs().filter(|(k, _)| *k != key).map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        url.set_query(None);
        if !rest.is_empty() {
            url.query_pairs_mut().extend_pairs(rest);
        }
    }
    let location = format!("{}{}", url.path(), url.query().map_or(String::new(), |q| format!("?{q}")));
    let (status, v) = match done {
        Ok(Done::Ok(None)) => (200, json!({ "type": "success", "status": 204, "location": location })),
        Ok(Done::Ok(Some(d))) => (200, json!({ "type": "success", "status": 200, "location": location, "data": data::stringify(&d) })),
        Ok(Done::Fail(s, d)) => (s, json!({ "type": "failure", "status": s, "location": location, "data": data::stringify(&d) })),
        Err(Stop::Redirect(s, to)) => (200, json!({ "type": "redirect", "status": s, "location": to })),
        Err(e) => {
            let (s, m) = told(e);
            (s, json!({ "type": "error", "location": location, "error": { "status": s, "message": m } }))
        }
    };
    Resp::json(&v).status(status).with("x-sveltekit-version", &k.version)
}

// ---- pages ----

async fn render(k: &Kostra, ev: &Rc<Ev>, page: &Page) -> Result<Resp, Stop> {
    let (mut status, mut form, mut broken) = (200, Value::Null, None);
    if ev.method == Method::POST {
        let done = run_action(ev, page).await;
        if negotiate(ev.header("accept").unwrap_or("*/*"), &["application/json", "text/html"]) == Some("application/json") {
            return Ok(action_json(k, ev, done));
        }
        match done {
            Ok(Done::Ok(d)) => form = d.unwrap_or(Value::Null),
            Ok(Done::Fail(s, d)) => (status, form) = (s, d),
            Err(e @ Stop::Redirect(..)) => return Err(e),
            Err(e) => broken = Some(e),
        }
        ev.take_uses();
    }
    let ids = &k.routes[page.id];
    // /obal: the empty page the phone opens without a signal; it takes its data from the phone's copy
    if page.id.starts_with("/obal") {
        return Ok(html(k, ev, &Shell { ids, title: None, status, data: None, form: &Value::Null, error: None, fetched: None }));
    }
    let loaded = match (broken, page.load) {
        (Some(e), _) => Err(e),
        (None, Some(load)) => guard(async { load(ev) }).await.map(|d| (format!("{{type:\"data\",data:{},uses:{}}}", data::script(&d), ev.take_uses()), (page.title)(&d), None)),
        // the library's page loads /library.json itself; its answer goes with the page
        (None, None) if page.id == "/[mode=song]" => guard(async { Ok(songs::library_page(ev)) }).await.map(|d| {
            let title = (page.title)(&d);
            ("null".into(), title, Some((format!("/library.json{}", ev.search()), d.to_string())))
        }),
        (None, None) => Ok(("null".into(), (page.title)(&Value::Null), None)),
    };
    match loaded {
        Ok((node, title, fetched)) => Ok(html(k, ev, &Shell { ids, title: Some(title), status, data: Some(node), form: &form, error: None, fetched })),
        Err(e @ Stop::Redirect(..)) => Err(e),
        Err(e) => {
            let (status, message) = told(e);
            Ok(html(k, ev, &Shell { ids: &[0, 1], title: None, status, data: None, form: &form, error: Some((status, message)), fetched: None }))
        }
    }
}
fn error_page(k: &Kostra, ev: &Ev, status: u16, message: &str) -> Resp {
    html(k, ev, &Shell { ids: &[0, 1], title: None, status, data: None, form: &Value::Null, error: Some((status, message.into())), fetched: None })
}

struct Shell<'a> {
    ids: &'a [usize],
    title: Option<String>,
    status: u16,
    /// the page's own data, after the layout's
    data: Option<String>,
    form: &'a Value,
    error: Option<(u16, String)>,
    /// an address the page's code asks for, and its answer
    fetched: Option<(String, String)>,
}
/// Text for HTML, as Svelte escapes it: in an attribute with the quote too.
fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;")
}
fn html(k: &Kostra, ev: &Ev, s: &Shell) -> Resp {
    let mut head = String::new();
    let mut seen: Vec<&str> = vec![];
    for (list, rel) in [(0, "modulepreload"), (1, "stylesheet")] {
        let of = |i: &usize| if list == 0 { &k.nodes[*i].imports } else { &k.nodes[*i].stylesheets };
        if list == 1 {
            if let Some(t) = &s.title {
                head += &format!("<title>{}</title>\n\t\t", escape(t));
            }
        }
        for f in (if list == 0 { &k.imports } else { &k.stylesheets }).iter().chain(s.ids.iter().flat_map(of)) {
            if !seen.contains(&f.as_str()) {
                seen.push(f);
                head += &format!("<link href=\"/{f}\" rel=\"{rel}\">\n\t\t");
            }
        }
    }
    let shell = s.data.is_none() && s.error.is_none();
    let start = if shell {
        String::new()
    } else {
        let layout = format!("{{type:\"data\",data:{},uses:{{}}}}", data::script(&layout(ev)));
        let error = s.error.as_ref().map_or("null".into(), |(status, m)| data::script(&json!({ "status": status, "message": m })));
        let status = if s.status != 200 && s.error.is_none() { format!(",\n\t\t\t\t\t\t\tstatus: {}", s.status) } else { String::new() };
        let ids = s.ids.iter().map(usize::to_string).collect::<Vec<_>>().join(", ");
        let data = s.data.as_ref().map_or(String::new(), |d| format!(",{d}"));
        format!(", {{\n\t\t\t\t\t\t\tnode_ids: [{ids}],\n\t\t\t\t\t\t\tdata: [{layout}{data}],\n\t\t\t\t\t\t\tform: {},\n\t\t\t\t\t\t\terror: {error}{status}\n\t\t\t\t\t\t}}", data::script(s.form))
    };
    let fetched = s.fetched.as_ref().map_or(String::new(), |(url, body)| {
        let json = data::script(&json!({ "status": 200, "statusText": "", "headers": {}, "body": body }));
        format!("\n\t\t\t<script type=\"application/json\" data-sveltekit-fetched data-url=\"{}\">{json}</script>", escape(url).replace('"', "&quot;"))
    });
    let hide = crate::modes::parse_hide(ev.cookie("hide").as_deref()).join(" ");
    let Kostra { global, version, start: kit, app, .. } = k;
    let page = format!(r#"<!doctype html>
<html lang="sk" data-hide="{hide}">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="text-scale" content="scale" />
		{head}
	</head>
	<body data-sveltekit-preload-data="hover">
		<div style="display: contents">
			{fetched}
			<script>
				{{
					{global} = {{
						base: "",
						version: "{version}"
					}};

					const element = document.currentScript.parentElement;

					import("/{kit}").then(async (kit) => {{
						kit.init({global});
						const app = await import("/{app}");
						kit.start(app, element{start});
					}});

					if ('serviceWorker' in navigator) {{
						const script_url = '/service-worker.js';
						const policy = globalThis?.window?.trustedTypes?.createPolicy(
							'sveltekit-trusted-url',
							{{ createScriptURL(url) {{ return url; }} }}
						);
						const sanitised = policy?.createScriptURL(script_url) ?? script_url;
						addEventListener('load', function () {{
							navigator.serviceWorker.register(sanitised, {{ type: 'module' }});
						}});
					}}
				}}
			</script>
		</div>
	</body>
</html>
"#);
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut h = DefaultHasher::new();
    page.hash(&mut h);
    let etag = format!("\"{:x}\"", h.finish());
    Resp::text(s.status, page).with("content-type", "text/html").with("x-sveltekit-page", "true").with("etag", &etag)
}

/// error.html, for an endpoint a browser opened as a page
fn static_error(status: u16, message: &str) -> Resp {
    let page = include_str!("error.html").replace("%sveltekit.status%", &status.to_string()).replace("%sveltekit.error.message%", &escape(message));
    Resp::text(status, page).with("content-type", "text/html; charset=utf-8")
}

/// The request's URL as the browser wrote it: https without ORIGIN, because the server stands behind a proxy.
pub fn origin(headers: &HeaderMap) -> Option<Url> {
    thread_local!(static FIXED: Option<Url> = std::env::var("ORIGIN").ok().map(|o| Url::parse(o.trim()).unwrap_or_else(|_| panic!("Invalid ORIGIN: '{o}'"))));
    let of = |env: &str| std::env::var(env).ok().filter(|h| !h.is_empty()).and_then(|h| headers.get(h.to_ascii_lowercase()).and_then(|v| v.to_str().ok()).map(str::to_string));
    if let Some(u) = FIXED.with(Clone::clone) {
        return Some(u);
    }
    let protocol = of("PROTOCOL_HEADER").unwrap_or_else(|| "https".into());
    let host = of("HOST_HEADER").or_else(|| headers.get("host").and_then(|v| v.to_str().ok()).map(str::to_string))?;
    let port = of("PORT_HEADER").map_or(String::new(), |p| format!(":{p}"));
    Url::parse(&format!("{}://{host}{port}", js::decode_uri_component(&protocol)?)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_browser_and_a_script_accept() {
        let both = ["application/json", "text/html"];
        assert_eq!(negotiate("*/*", &both), Some("application/json"));
        assert_eq!(negotiate("text/html,application/xhtml+xml,*/*;q=0.8", &both), Some("text/html"));
        assert_eq!(negotiate("text/html, */*;q=0.1", &["*", "text/html"]), Some("text/html"));
    }

    #[test]
    fn a_fixed_word_goes_before_a_param() {
        assert!(matches("/manager/[id=id]", "/manager/novy").is_none());
        assert_eq!(matches("/[mode=song]/song/[id=id]", "/chords/song/12").unwrap(), [("mode", "chords".to_string()), ("id", "12".to_string())]);
        assert!(matches("/[mode=song]", "/x").is_none());
    }
}
