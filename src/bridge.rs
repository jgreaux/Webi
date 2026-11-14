use crate::{
    documents,
    error::{Error, Result, invalid},
    files,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    path::PathBuf,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
#[derive(Deserialize, Debug)]
pub struct Call {
    pub id: u64,
    pub scope: String,
    pub method: String,
    #[serde(default)]
    pub args: Vec<Value>,
}
#[derive(Serialize)]
pub struct Reply {
    pub id: u64,
    pub value: Value,
    pub error: Option<String>,
}
pub struct Session {
    pub source: PathBuf,
    pub data: PathBuf,
    pub database: PathBuf,
    pub origin: String,
    pub active: AtomicBool,
    pub gate: Mutex<()>,
}
impl Session {
    pub fn close(&self) {
        self.active.store(false, Ordering::SeqCst);
    }
    pub fn execute(&self, origin: &str, call: &Call) -> Result<Value> {
        let _guard = self
            .gate
            .lock()
            .map_err(|_| invalid("Session indisponible"))?;
        if !self.active.load(Ordering::SeqCst) || !authorized(origin, &self.origin) {
            return Err(Error::Denied(
                "document non autorisé ou application fermée".into(),
            ));
        }
        match call.scope.as_str() {
            "fs" => files::execute(&self.data, &call.method, &call.args),
            "source" => files::execute(&self.source, &call.method, &call.args),
            "db" => documents::execute(&self.database, &call.method, &call.args),
            _ => Err(invalid("API inconnue")),
        }
    }
}
pub fn authorized(url: &str, origin: &str) -> bool {
    match (url::Url::parse(url), url::Url::parse(origin)) {
        (Ok(u), Ok(o)) => {
            u.scheme() == o.scheme()
                && u.host_str() == o.host_str()
                && u.port() == o.port()
                && u.username().is_empty()
                && u.password().is_none()
        }
        _ => false,
    }
}
pub fn reply(id: u64, r: Result<Value>) -> Reply {
    match r {
        Ok(value) => Reply {
            id,
            value,
            error: None,
        },
        Err(e) => Reply {
            id,
            value: Value::Null,
            error: Some(e.to_string()),
        },
    }
}
