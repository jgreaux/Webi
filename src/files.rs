use crate::error::{Error, Result, invalid};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
pub const MAX_FILE: u64 = 32 * 1024 * 1024;

pub fn relative(path: &str) -> Result<PathBuf> {
    if path.contains('\0')
        || path.contains('\\')
        || path.contains(':')
        || path.starts_with('/')
        || path.split('/').any(|s| s == "..")
    {
        return Err(Error::Denied("chemin relatif invalide".into()));
    }
    // The same portable syntax is used on every platform (including Windows devices/ADS).
    for part in path.split('/') {
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        if part.ends_with(' ')
            || part.ends_with('.')
            || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.as_bytes()[3].is_ascii_digit())
        {
            return Err(invalid("Nom de fichier non portable"));
        }
    }
    Ok(path.split('/').filter(|s| !s.is_empty()).collect())
}
pub fn confined(root: &Path, path: &str) -> Result<PathBuf> {
    let rel = relative(path)?;
    let mut p = root.to_path_buf();
    // All roots are private, never writable by an app except through this serialized API.
    if fs::symlink_metadata(&p)?.file_type().is_symlink() {
        return Err(Error::Denied("lien symbolique".into()));
    }
    for part in rel.components() {
        p.push(part);
        match fs::symlink_metadata(&p) {
            Ok(m) if m.file_type().is_symlink() => {
                return Err(Error::Denied("lien symbolique".into()));
            }
            Ok(_) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(p)
}
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or_else(|| invalid("Parent absent"))?;
    fs::create_dir_all(parent)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path).map_err(|e| Error::Io(e.error))?;
    // The rename is the commit point: do not report failure after it succeeded.
    #[cfg(unix)]
    {
        if let Ok(dir) = fs::File::open(parent) {
            let _ = dir.sync_all();
        }
    }
    Ok(())
}
pub fn execute(root: &Path, method: &str, args: &[Value]) -> Result<Value> {
    let path = match args.first() {
        Some(Value::String(s)) => s.as_str(),
        None if method == "readDirectory" => "",
        _ => return Err(invalid("Chemin attendu")),
    };
    let target = confined(root, path)?;
    match method {
        "exists" => match fs::metadata(target) {
            Ok(_) => Ok(json!(true)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!(false)),
            Err(e) => Err(e.into()),
        },
        "mkdir" => {
            fs::create_dir_all(target)?;
            Ok(Value::Null)
        }
        "remove" => {
            if target == root {
                return Err(Error::Denied("suppression de la racine interdite".into()));
            }
            if target.is_dir() {
                fs::remove_dir_all(target)?;
            } else {
                fs::remove_file(target)?;
            }
            Ok(Value::Null)
        }
        "readDirectory" => {
            let mut entries = Vec::new();
            for e in fs::read_dir(target)? {
                let e = e?;
                let t = e.file_type()?;
                if t.is_symlink() {
                    return Err(Error::Denied("lien symbolique".into()));
                }
                entries.push((e.file_name().to_string_lossy().into_owned(), t.is_dir()));
            }
            entries.sort_by(|a, b| a.0.cmp(&b.0));
            Ok(Value::Array(
                entries
                    .into_iter()
                    .map(|(n, d)| json!({"name":n,"isDirectory":d}))
                    .collect(),
            ))
        }
        "readFile" | "writeFile" => {
            let i = if method == "readFile" { 1 } else { 2 };
            let enc = match args.get(i) {
                None => "utf8",
                Some(Value::String(s)) => s,
                _ => return Err(invalid("Encodage attendu")),
            };
            if enc != "utf8" && enc != "base64" {
                return Err(invalid("Encodage : utf8 ou base64"));
            }
            if method == "readFile" {
                if fs::metadata(&target)?.len() > MAX_FILE {
                    return Err(invalid("Fichier supérieur à 32 Mio"));
                }
                let bytes = fs::read(target)?;
                Ok(json!(if enc == "base64" {
                    STANDARD.encode(bytes)
                } else {
                    String::from_utf8(bytes).map_err(|_| invalid("UTF-8 invalide"))?
                }))
            } else {
                let s = args
                    .get(1)
                    .and_then(Value::as_str)
                    .ok_or_else(|| invalid("Contenu chaîne attendu"))?;
                let bytes = if enc == "base64" {
                    STANDARD.decode(s).map_err(|_| invalid("Base64 invalide"))?
                } else {
                    s.as_bytes().to_vec()
                };
                if bytes.len() as u64 > MAX_FILE {
                    return Err(invalid("Fichier supérieur à 32 Mio"));
                }
                atomic_write(&target, &bytes)?;
                Ok(Value::Null)
            }
        }
        _ => Err(invalid("Méthode fichier inconnue")),
    }
}
