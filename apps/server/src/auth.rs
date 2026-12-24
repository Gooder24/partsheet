//! You sign in with your name and password from spevnik.mustangy.sk, which says yes or no. Then a signed cookie keeps you
//! signed in on this device.
use std::cell::OnceCell;
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::time::Duration;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hmac::{Hmac, Mac};
use sha2::Sha256;

use crate::{db, js};

pub const COOKIE: &str = "ps_session";
pub const MAX_AGE: i64 = 60 * 60 * 24 * 180;

#[derive(Clone, Debug, PartialEq)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub name: String,
    pub admin: bool,
}

/// Next to the database, made on first use; deleting it signs everyone out.
fn mac(payload: &str) -> Hmac<Sha256> {
    thread_local!(static KEY: OnceCell<Vec<u8>> = const { OnceCell::new() });
    KEY.with(|k| {
        let key = k.get_or_init(|| {
            let file = db::beside("session-secret");
            if !file.exists() {
                let hex: String = js::random::<32>().iter().map(|b| format!("{b:02x}")).collect();
                let mut f = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&file).expect("session-secret");
                f.write_all(hex.as_bytes()).expect("session-secret");
            }
            let hex = std::fs::read_to_string(&file).expect("session-secret");
            // Buffer.from(text, 'hex') stops at the first pair that is not one
            hex.trim().as_bytes().chunks_exact(2).map_while(|p| u8::from_str_radix(std::str::from_utf8(p).ok()?, 16).ok()).collect()
        });
        let mut m = Hmac::<Sha256>::new_from_slice(key).expect("key");
        m.update(payload.as_bytes());
        m
    })
}

pub fn session_value(username: &str) -> String {
    let payload = format!("{}.{}", B64.encode(username), js::now_ms() / 1000 + MAX_AGE);
    let sign = B64.encode(mac(&payload).finalize().into_bytes());
    format!("{payload}.{sign}")
}

pub fn user_of(value: Option<&str>) -> Option<User> {
    let mut p = value?.split('.');
    let (name, exp, sign) = (p.next()?, p.next()?, p.next()?);
    mac(&format!("{name}.{exp}")).verify_slice(&B64.decode(sign).ok()?).ok()?;
    if js::number(exp) < js::now_ms() as f64 / 1000.0 {
        return None;
    }
    let name = String::from_utf8(B64.decode(name).ok()?).ok()?;
    db::one("SELECT id, username, name, is_admin FROM users WHERE username = ?", [name], |r| {
        let (username, name): (String, Option<String>) = (r.get(1)?, r.get(2)?);
        Ok(User { id: r.get(0)?, name: name.filter(|n| !n.is_empty()).unwrap_or_else(|| username.clone()), username, admin: r.get::<_, i64>(3)? != 0 })
    })
}

pub enum Password {
    Ok,
    /// name or password
    Wrong,
    /// signs in there, but has no account here yet
    Unknown,
    /// the old site did not answer
    Down,
}

pub async fn check_password(username: &str, password: &str) -> Password {
    let site = std::env::var("SPEVNIK_URL").unwrap_or_else(|_| "https://spevnik.mustangy.sk".into());
    let form = url::form_urlencoded::Serializer::new(String::new()).extend_pairs([("username", username), ("password", password), ("submit", "Login")]).finish();
    // the old site answers a right password with a redirect back to its settings, a wrong one with the form again
    let status = tokio::task::spawn_blocking(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).timeout_global(Some(Duration::from_secs(15))).build().into();
        agent.post(format!("{site}/user_settings.php")).header("user-agent", "Partsheet (partsheet.dvoriste.xyz)").header("content-type", "application/x-www-form-urlencoded").send(form).map(|r| r.status().as_u16())
    }).await;
    match status {
        Ok(Ok(302)) if db::one("SELECT 1 FROM users WHERE username = ?", [username], |_| Ok(())).is_some() => Password::Ok,
        Ok(Ok(302)) => Password::Unknown,
        Ok(Ok(s)) if s < 500 => Password::Wrong,
        _ => Password::Down,
    }
}

/// Admins edit every song, everyone else the songs they added.
pub fn can_edit(user: Option<&User>, owner_id: Option<i64>) -> bool {
    user.is_some_and(|u| u.admin || Some(u.id) == owner_id)
}
