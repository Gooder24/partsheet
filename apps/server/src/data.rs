//! Page data in SvelteKit's formats: `stringify` is devalue's (what `__data.json` carries), `script` is JSON safe inside
//! a <script> (what a page starts from).
use std::collections::HashMap;

use serde_json::Value;

fn quote(s: &str) -> String {
    let q = serde_json::to_string(s).expect("json");
    if q.contains(['<', '\u{2028}', '\u{2029}']) { safe(&q) } else { q }
}
fn safe(json: &str) -> String {
    json.replace('<', "\\u003C").replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029")
}

/// JSON that a <script> can hold.
pub fn script(v: &Value) -> String {
    safe(&v.to_string())
}

/// devalue.stringify: every value once in one flat list, objects and lists hold the places of theirs. The same text or
/// number anywhere is one entry; two objects are two, equal or not.
pub fn stringify(v: &Value) -> String {
    let mut f = Flat { out: vec![], texts: HashMap::new(), plain: HashMap::new() };
    f.put(v);
    let mut s = String::with_capacity(f.out.iter().map(|x| x.len() + 1).sum::<usize>() + 2);
    s.push('[');
    for (i, x) in f.out.iter().enumerate() {
        if i > 0 {
            s.push(',');
        }
        s.push_str(x);
    }
    s.push(']');
    s
}

struct Flat<'a> {
    out: Vec<String>,
    texts: HashMap<&'a str, usize>,
    /// null, true, false and numbers by how they are written
    plain: HashMap<String, usize>,
}
impl<'a> Flat<'a> {
    fn put(&mut self, v: &'a Value) -> usize {
        let at = self.out.len();
        match v {
            Value::String(s) => {
                if let Some(i) = self.texts.get(s.as_str()) {
                    return *i;
                }
                self.texts.insert(s, at);
                self.out.push(quote(s));
            }
            Value::Array(a) => {
                self.out.push(String::new());
                let mut s = String::from("[");
                for (i, x) in a.iter().enumerate() {
                    if i > 0 {
                        s.push(',');
                    }
                    s.push_str(&self.put(x).to_string());
                }
                s.push(']');
                self.out[at] = s;
            }
            Value::Object(m) => {
                self.out.push(String::new());
                let mut s = String::from("{");
                for (i, (k, x)) in m.iter().enumerate() {
                    if i > 0 {
                        s.push(',');
                    }
                    s.push_str(&quote(k));
                    s.push(':');
                    s.push_str(&self.put(x).to_string());
                }
                s.push('}');
                self.out[at] = s;
            }
            _ => {
                let s = v.to_string();
                if let Some(i) = self.plain.get(&s) {
                    return *i;
                }
                self.plain.insert(s.clone(), at);
                self.out.push(s);
            }
        }
        at
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn as_devalue_writes_it() {
        assert_eq!(stringify(&json!({ "user": null })), r#"[{"user":1},null]"#);
        assert_eq!(stringify(&json!({ "a": [1, 1, "x"], "b": "x", "c": true })), r#"[{"a":1,"b":3,"c":4},[2,2,3],1,"x",true]"#);
        assert_eq!(stringify(&json!("</script>")), r#"["\u003C/script>"]"#);
    }
}
