use crate::error::{Result, invalid};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::path::Path;
pub const MAX_PAYLOAD: usize = 1024 * 1024;
pub const MAX_RESPONSE: usize = 8 * 1024 * 1024;
fn key(v: Option<&Value>) -> Result<&str> {
    let s = v
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("Collection et id doivent être des chaînes"))?;
    if s.trim().is_empty() || s.contains('\0') || s.len() > 512 {
        return Err(invalid(
            "Collection/id : 1 à 512 octets UTF-8, non blanc, sans NUL",
        ));
    }
    Ok(s)
}
pub fn execute(path: &Path, method: &str, args: &[Value]) -> Result<Value> {
    let serialized = method.ends_with("Serialized");
    let method = method.strip_suffix("Serialized").unwrap_or(method);
    // Validate the entire call before opening (and thus creating) the database.
    let collection = if method == "list" && args.is_empty() {
        None
    } else {
        Some(key(args.first())?)
    };
    let id = if matches!(method, "set" | "get" | "del") {
        Some(key(args.get(1))?)
    } else {
        None
    };
    let payload = if method == "set" {
        let text = if serialized {
            let text = args
                .get(2)
                .and_then(Value::as_str)
                .ok_or_else(|| invalid("Payload JSON sérialisé attendu"))?;
            if text.len() > MAX_PAYLOAD {
                return Err(invalid("Payload supérieur à 1 Mio"));
            }
            let raw: Box<serde_json::value::RawValue> = serde_json::from_str(text)?;
            if !raw.get().starts_with('{') {
                return Err(invalid("Payload : objet JSON attendu"));
            }
            text.to_owned()
        } else {
            let v = args
                .get(2)
                .filter(|v| v.is_object())
                .ok_or_else(|| invalid("Payload : objet JSON attendu"))?;
            serde_json::to_string(v)?
        };
        if text.len() > MAX_PAYLOAD {
            return Err(invalid("Payload supérieur à 1 Mio"));
        }
        Some(text)
    } else {
        None
    };
    let (mut limit, mut offset) = (100u64, 0u64);
    if method == "list" && collection.is_some() {
        if let Some(opts) = args.get(1) {
            let o = opts
                .as_object()
                .ok_or_else(|| invalid("Options : objet attendu"))?;
            if let Some(v) = o.get("limit") {
                limit = v.as_u64().ok_or_else(|| invalid("limit entier attendu"))?;
            }
            if let Some(v) = o.get("offset") {
                offset = v.as_u64().ok_or_else(|| invalid("offset entier attendu"))?;
            }
        }
        if !(1..=1000).contains(&limit) || offset > 9_007_199_254_740_991 {
            return Err(invalid("Pagination invalide"));
        }
    }
    if !matches!(method, "set" | "get" | "del" | "list") {
        return Err(invalid("Méthode documentaire inconnue"));
    }
    let db = Connection::open(path)?;
    db.busy_timeout(std::time::Duration::from_secs(5))?;
    db.execute_batch("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS documents (id TEXT NOT NULL, collection TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(collection,id));")?;
    let result = match method {
        "set" => {
            db.execute("INSERT INTO documents(collection,id,payload) VALUES (?1,?2,?3) ON CONFLICT(collection,id) DO UPDATE SET payload=excluded.payload",params![collection,id,payload])?;
            json!(id)
        }
        "get" => {
            let s: Option<String> = db
                .query_row(
                    "SELECT payload FROM documents WHERE collection=?1 AND id=?2",
                    params![collection, id],
                    |r| r.get(0),
                )
                .optional()?;
            match s {
                Some(s) if serialized => json!(s),
                Some(s) => serde_json::from_str(&s)?,
                None => Value::Null,
            }
        }
        "del" => json!(
            db.execute(
                "DELETE FROM documents WHERE collection=?1 AND id=?2",
                params![collection, id]
            )? > 0
        ),
        "list" => {
            let mut out = Vec::new();
            let mut size = 2usize;
            if let Some(c) = collection {
                let mut stmt=db.prepare("SELECT id,payload FROM documents WHERE collection=?1 ORDER BY id COLLATE BINARY LIMIT ?2 OFFSET ?3")?;
                let mut rows = stmt.query(params![c, limit as i64, offset as i64])?;
                while let Some(r) = rows.next()? {
                    let id: String = r.get(0)?;
                    let p: String = r.get(1)?;
                    let item = if serialized {
                        json!({"id":id,"payload":p})
                    } else {
                        json!({"id":id,"payload":serde_json::from_str::<Value>(&p)?})
                    };
                    size += if serialized {
                        serde_json::to_vec(&id)?.len() + p.len() + 18 + usize::from(!out.is_empty())
                    } else {
                        serde_json::to_vec(&item)?.len() + usize::from(!out.is_empty())
                    };
                    if size > MAX_RESPONSE {
                        return Err(invalid("Réponse supérieure à 8 Mio ; réduire limit"));
                    }
                    out.push(item);
                }
            } else {
                let mut stmt = db.prepare(
                    "SELECT DISTINCT collection FROM documents ORDER BY collection COLLATE BINARY",
                )?;
                let mut rows = stmt.query([])?;
                while let Some(r) = rows.next()? {
                    let s: String = r.get(0)?;
                    size += serde_json::to_vec(&s)?.len() + usize::from(!out.is_empty());
                    if size > MAX_RESPONSE {
                        return Err(invalid("Réponse supérieure à 8 Mio"));
                    }
                    out.push(json!(s));
                }
            }
            Value::Array(out)
        }
        _ => unreachable!(),
    };
    if !serialized && serde_json::to_vec(&result)?.len() > MAX_RESPONSE {
        return Err(invalid("Réponse supérieure à 8 Mio"));
    }
    Ok(result)
}
