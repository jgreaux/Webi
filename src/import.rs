use crate::{
    error::{Error, Result, invalid},
    files,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use scraper::{Html, Selector};
use serde_json::Value;
use std::{fs, path::Path};

pub fn copy_tree(from: &Path, to: &Path) -> Result<()> {
    let m = fs::symlink_metadata(from)?;
    if m.file_type().is_symlink() {
        return Err(Error::Denied(
            "Import : les liens symboliques sont interdits".into(),
        ));
    }
    if !m.is_dir() {
        return Err(invalid("Un dossier est requis"));
    }
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let t = e.file_type()?;
        if t.is_symlink() {
            return Err(Error::Denied(format!(
                "Lien symbolique : {}",
                e.path().display()
            )));
        }
        let name = e.file_name();
        let name = name
            .to_str()
            .ok_or_else(|| invalid("Nom de fichier non UTF-8"))?;
        files::relative(name)?;
        let dst = to.join(name);
        if t.is_dir() {
            copy_tree(&e.path(), &dst)?;
        } else if t.is_file() {
            fs::copy(e.path(), dst)?;
        } else {
            return Err(invalid("Fichier spécial interdit"));
        }
    }
    Ok(())
}
fn local(root: &Path, base: &str, reference: &str) -> Option<std::path::PathBuf> {
    if reference.starts_with("//") || url::Url::parse(reference).is_ok() {
        return None;
    }
    let u = url::Url::parse(&format!("https://local.invalid/{base}"))
        .ok()?
        .join(reference)
        .ok()?;
    if u.host_str() != Some("local.invalid") || u.scheme() != "https" {
        return None;
    }
    let p = percent_encoding::percent_decode_str(u.path().trim_start_matches('/'))
        .decode_utf8()
        .ok()?;
    files::confined(root, &p).ok().filter(|p| p.is_file())
}
pub fn metadata(root: &Path, fallback: &str) -> Result<(String, Option<String>)> {
    let index = root.join("index.html");
    if !index.is_file() {
        return Err(invalid("index.html doit être présent à la racine"));
    }
    if fs::metadata(&index)?.len() > 8 * 1024 * 1024 {
        return Err(invalid("index.html trop volumineux"));
    }
    let text = fs::read_to_string(index)?;
    let html = Html::parse_document(&text);
    let sel = Selector::parse("link").map_err(|_| invalid("Sélecteur interne"))?;
    let mut manifest = None;
    let mut touch = Vec::new();
    let mut icons = Vec::new();
    for el in html.select(&sel) {
        let rel = el.value().attr("rel").unwrap_or("").to_ascii_lowercase();
        let href = el.value().attr("href").unwrap_or("");
        if rel.split_whitespace().any(|r| r == "manifest")
            && let Some(p) = local(root, "index.html", href)
            && fs::metadata(&p)?.len() < 1024 * 1024
            && let Ok(v) = serde_json::from_slice::<Value>(&fs::read(&p)?)
        {
            manifest = Some((p, v));
        }
        if rel.split_whitespace().any(|r| r == "apple-touch-icon") {
            touch.push(href.to_string());
        } else if rel.split_whitespace().any(|r| r == "icon") {
            icons.push(href.to_string());
        }
    }
    let title_sel = Selector::parse("title").map_err(|_| invalid("Sélecteur interne"))?;
    let title = html
        .select(&title_sel)
        .next()
        .map(|e| e.text().collect::<String>());
    let name = manifest
        .as_ref()
        .and_then(|(_, v)| {
            ["name", "short_name"].iter().find_map(|k| {
                v.get(k)
                    .and_then(Value::as_str)
                    .filter(|s| !s.trim().is_empty())
            })
        })
        .map(str::to_owned)
        .or_else(|| title.filter(|s| !s.trim().is_empty()))
        .unwrap_or_else(|| fallback.to_owned());
    let mut candidates = Vec::new();
    for href in touch.into_iter().chain(icons) {
        if let Some(p) = local(root, "index.html", &href) {
            candidates.push(p);
        }
    }
    if let Some((path, v)) = manifest
        && let Some(items) = v.get("icons").and_then(Value::as_array)
    {
        for item in items {
            if let Some(s) = item.get("src").and_then(Value::as_str) {
                let base = path
                    .strip_prefix(root)
                    .map_err(|_| invalid("Manifeste hors racine"))?
                    .to_string_lossy();
                if let Some(p) = local(root, &base, s) {
                    candidates.push(p);
                }
            }
        }
    }
    candidates.push(root.join("favicon.ico"));
    let mut icon = None;
    for path in candidates {
        if let Ok(m) = fs::metadata(&path)
            && m.len() <= 512 * 1024
        {
            let mime = mime_guess::from_path(&path).first_or_octet_stream();
            if matches!(
                mime.essence_str(),
                "image/png"
                    | "image/jpeg"
                    | "image/x-icon"
                    | "image/vnd.microsoft.icon"
                    | "image/webp"
                    | "image/gif"
            ) {
                icon = Some(format!(
                    "data:{};base64,{}",
                    mime,
                    STANDARD.encode(fs::read(path)?)
                ));
                break;
            }
        }
    }
    Ok((name.chars().take(200).collect(), icon))
}
