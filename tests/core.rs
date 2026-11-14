use serde_json::{Value, json};
use std::{
    fs,
    sync::{Arc, Mutex, atomic::AtomicBool},
};
use webdesk::{
    bridge::{Call, Session},
    documents, files,
    library::Library,
};
fn source(title: &str) -> tempfile::TempDir {
    let t = tempfile::tempdir().unwrap();
    fs::write(
        t.path().join("index.html"),
        format!("<title>{title}</title>"),
    )
    .unwrap();
    t
}
#[test]
fn portable_confinement() {
    let t = tempfile::tempdir().unwrap();
    for p in [
        "../secret",
        "a/../b",
        "/etc/passwd",
        "C:/x",
        "\\\\host\\x",
        "a\0b",
        "a\\..\\b",
        "NUL.txt",
        "x.",
        "a/./b",
    ] {
        assert!(files::confined(t.path(), p).is_err(), "{p}");
    }
    assert!(files::execute(t.path(), "remove", &[json!("")]).is_err());
}
#[cfg(unix)]
#[test]
fn links_refused() {
    let t = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(outside.path(), t.path().join("escape")).unwrap();
    assert!(files::confined(t.path(), "escape/nope").is_err());
    let storage = tempfile::tempdir().unwrap();
    let mut l = Library::load(storage.path().into()).unwrap();
    assert!(l.import(t.path(), None).is_err());
    assert!(l.catalogue.apps.is_empty());
}
#[test]
fn files_atomic_and_encodings() {
    let t = tempfile::tempdir().unwrap();
    files::execute(t.path(), "writeFile", &[json!("a/b.txt"), json!("é")]).unwrap();
    assert_eq!(
        files::execute(t.path(), "readFile", &[json!("a/b.txt")]).unwrap(),
        json!("é")
    );
    assert_eq!(
        files::execute(t.path(), "readFile", &[json!("a/b.txt"), json!("base64")]).unwrap(),
        json!("w6k=")
    );
    let bad = files::execute(
        t.path(),
        "writeFile",
        &[json!("a/b.txt"), json!("!"), json!("base64")],
    );
    assert!(bad.is_err());
    assert_eq!(fs::read_to_string(t.path().join("a/b.txt")).unwrap(), "é");
    assert_eq!(
        files::execute(t.path(), "mkdir", &[json!("x/y")]).unwrap(),
        Value::Null
    );
}
#[test]
fn documentary_contract() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path().join("documents.sqlite");
    for args in [vec![Value::Null], vec![json!("")], vec![json!("   ")]] {
        assert!(documents::execute(&p, "list", &args).is_err());
        assert!(!p.exists());
    }
    assert!(documents::execute(&p, "set", &[json!("c"), json!("id"), json!([])]).is_err());
    assert!(!p.exists());
    assert_eq!(documents::execute(&p, "list", &[]).unwrap(), json!([]));
    for id in ["z", "A", "é", "a"] {
        assert_eq!(
            documents::execute(&p, "set", &[json!("c"), json!(id), json!({"n":1})]).unwrap(),
            json!(id)
        );
    }
    documents::execute(
        &p,
        "set",
        &[json!("c"), json!("A"), json!({"replaced":true})],
    )
    .unwrap();
    assert_eq!(
        documents::execute(&p, "get", &[json!("c"), json!("A")]).unwrap(),
        json!({"replaced":true})
    );
    assert_eq!(
        documents::execute(&p, "list", &[json!("c"), json!({"limit":2,"offset":1})]).unwrap(),
        json!([{"id":"a","payload":{"n":1}},{"id":"z","payload":{"n":1}}])
    );
    assert_eq!(
        documents::execute(&p, "get", &[json!("c"), json!("absent")]).unwrap(),
        Value::Null
    );
    assert_eq!(
        documents::execute(&p, "del", &[json!("c"), json!("absent")]).unwrap(),
        json!(false)
    );
    for id in ["A", "a", "z", "é"] {
        assert_eq!(
            documents::execute(&p, "del", &[json!("c"), json!(id)]).unwrap(),
            json!(true)
        );
    }
    assert_eq!(documents::execute(&p, "list", &[]).unwrap(), json!([]));
}
#[test]
fn documentary_limits() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path().join("d.sqlite");
    for opts in [
        json!({"limit":0}),
        json!({"limit":1001}),
        json!({"limit":1.5}),
        json!({"offset":-1}),
        json!({"offset":9007199254740992u64}),
    ] {
        assert!(documents::execute(&p, "list", &[json!("c"), opts]).is_err());
        assert!(!p.exists());
    }
    for c in ["a\0b".into(), "é".repeat(257)] {
        assert!(documents::execute(&p, "get", &[json!(c), json!("id")]).is_err());
    }
    let payload = json!({"v":"x".repeat(1024*1024)});
    assert!(documents::execute(&p, "set", &[json!("c"), json!("id"), payload]).is_err());
    assert!(!p.exists());
    let payload = json!({"v":"x".repeat(950_000)});
    for i in 0..10 {
        documents::execute(
            &p,
            "set",
            &[json!("c"), json!(i.to_string()), payload.clone()],
        )
        .unwrap();
    }
    assert!(documents::execute(&p, "list", &[json!("c")]).is_err());
    assert!(documents::execute(&p, "list", &[json!("c"), json!({"limit":2})]).is_ok());
}
#[test]
fn update_and_isolation() {
    let storage = tempfile::tempdir().unwrap();
    let mut l = Library::load(storage.path().into()).unwrap();
    let s = source("Avant");
    let a = l.import(s.path(), None).unwrap();
    let b = l.import(s.path(), None).unwrap();
    assert_ne!(a.id, b.id);
    assert!(!l.app_root(a.id).join("documents.sqlite").exists());
    fs::write(l.app_root(a.id).join("data/notes.txt"), "persistant").unwrap();
    documents::execute(
        &l.app_root(a.id).join("documents.sqlite"),
        "set",
        &[json!("c"), json!("id"), json!({"v":2})],
    )
    .unwrap();
    let updated = l.import(source("Après").path(), Some(a.id)).unwrap();
    assert_eq!(a.id, updated.id);
    assert_ne!(a.revision, updated.revision);
    assert_eq!(
        fs::read_to_string(l.app_root(a.id).join("data/notes.txt")).unwrap(),
        "persistant"
    );
    assert!(!l.app_root(b.id).join("data/notes.txt").exists());
    assert_eq!(
        documents::execute(
            &l.app_root(a.id).join("documents.sqlite"),
            "get",
            &[json!("c"), json!("id")]
        )
        .unwrap(),
        json!({"v":2})
    );
    drop(l);
    let reloaded = Library::load(storage.path().into()).unwrap();
    assert_eq!(reloaded.get(a.id).unwrap().name, "Après");
    assert!(s.path().join("index.html").exists());
}
#[test]
fn failures_leave_old_revision() {
    let t = tempfile::tempdir().unwrap();
    let mut l = Library::load(t.path().into()).unwrap();
    let a = l.import(source("Old").path(), None).unwrap();
    assert!(
        l.import(tempfile::tempdir().unwrap().path(), Some(a.id))
            .is_err()
    );
    assert_eq!(l.get(a.id).unwrap().revision, a.revision);
    fs::remove_file(t.path().join("library.json")).unwrap();
    fs::create_dir(t.path().join("library.json")).unwrap();
    assert!(l.import(source("New").path(), Some(a.id)).is_err());
    assert_eq!(l.get(a.id).unwrap().revision, a.revision);
    assert!(l.source(&a).join("index.html").is_file());
}
#[test]
fn closed_session_and_drain() {
    let t = tempfile::tempdir().unwrap();
    let session = Arc::new(Session {
        source: t.path().into(),
        data: t.path().into(),
        database: t.path().join("d.sqlite"),
        origin: "webdesk://a".into(),
        active: AtomicBool::new(true),
        gate: Mutex::new(()),
    });
    let call = Call {
        id: 1,
        scope: "fs".into(),
        method: "writeFile".into(),
        args: vec![json!("notes"), json!("ok")],
    };
    assert!(session.execute("https://remote", &call).is_err());
    assert!(session.execute("webdesk://b", &call).is_err());
    let guard = session.gate.lock().unwrap();
    let s = session.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    let thread = std::thread::spawn(move || {
        let result = s.execute("webdesk://a/index.html", &call);
        tx.send(result.is_err()).unwrap();
    });
    assert!(rx.try_recv().is_err());
    session.close();
    drop(guard);
    assert!(rx.recv().unwrap());
    thread.join().unwrap();
    assert!(!t.path().join("notes").exists());
}
#[test]
fn deletion_tombstone_is_retryable() {
    let t = tempfile::tempdir().unwrap();
    let mut l = Library::load(t.path().into()).unwrap();
    let a = l.import(source("App").path(), None).unwrap();
    l.mark_delete(a.id).unwrap();
    assert!(l.get(a.id).is_err());
    drop(l);
    let mut l = Library::load(t.path().into()).unwrap();
    assert_eq!(l.catalogue.pending_deletions, vec![a.id]);
    l.finish_delete(a.id).unwrap();
    assert!(!l.app_root(a.id).exists());
    assert!(l.catalogue.pending_deletions.is_empty());
}
#[test]
fn metadata_priority() {
    let t = source("Titre");
    fs::write(t.path().join("index.html"),"<title>Titre</title><link rel=manifest href=manifest.json><link rel=icon href=https://remote/icon.png>").unwrap();
    fs::write(t.path().join("manifest.json"), r#"{"name":"Manifeste"}"#).unwrap();
    let (name, icon) = webdesk::import::metadata(t.path(), "Dossier").unwrap();
    assert_eq!(name, "Manifeste");
    assert!(icon.is_none());
}

#[test]
fn catalogue_lock_order_and_preferences() {
    let t = tempfile::tempdir().unwrap();
    let mut l = Library::load(t.path().into()).unwrap();
    assert!(Library::load(t.path().into()).is_err());
    let a = l.import(source("A").path(), None).unwrap();
    let b = l.import(source("B").path(), None).unwrap();
    assert!(l.reorder(vec![a.id, a.id]).is_err());
    l.reorder(vec![b.id, a.id]).unwrap();
    l.pin(true).unwrap();
    drop(l);
    let l = Library::load(t.path().into()).unwrap();
    assert!(l.catalogue.pinned);
    assert_eq!(l.catalogue.apps[0].id, b.id);
}

#[test]
fn serialized_documents_preserve_javascript_json() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path().join("d.sqlite");
    let text = r#"{"s":"\ud800","n":100000000000000000000}"#;
    documents::execute(&p, "setSerialized", &[json!("c"), json!("id"), json!(text)]).unwrap();
    assert_eq!(
        documents::execute(&p, "getSerialized", &[json!("c"), json!("id")]).unwrap(),
        json!(text)
    );
    assert_eq!(
        documents::execute(&p, "listSerialized", &[json!("c")]).unwrap(),
        json!([{"id":"id","payload":text}])
    );
    for text in ["null", "[]", "{\"s\":}"] {
        assert!(
            documents::execute(
                &p,
                "setSerialized",
                &[json!("c"), json!("bad"), json!(text)]
            )
            .is_err()
        );
    }
}
