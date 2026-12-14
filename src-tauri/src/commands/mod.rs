pub mod clipboard;
pub mod files;
pub mod history;
pub mod layout;
pub mod presets;
pub mod settings;
pub mod shells;
pub mod terminal;
pub mod window;

use serde_json::{Map, Value};

/// Every command resolves to this shape and **never rejects** (plan §3.1):
/// `{success:true, ...}` or `{success:false, error}`. The renderer has no
/// `.catch` on `saveLayout`, and `TerminalComponent` only branches on the
/// resolved value, so a rejected promise would be an unhandled rejection.
pub fn ok(extra: &[(&str, Value)]) -> Value {
    let mut map = Map::new();
    map.insert("success".to_owned(), Value::Bool(true));
    for (key, value) in extra {
        map.insert((*key).to_owned(), value.clone());
    }
    Value::Object(map)
}

pub fn err<E: std::fmt::Display>(error: E) -> Value {
    let mut map = Map::new();
    map.insert("success".to_owned(), Value::Bool(false));
    map.insert("error".to_owned(), Value::String(error.to_string()));
    Value::Object(map)
}