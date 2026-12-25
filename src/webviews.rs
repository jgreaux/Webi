use crate::{Event, Job};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, atomic::AtomicBool, mpsc::SyncSender},
};
use tao::{event_loop::EventLoopProxy, window::Window};
use uuid::Uuid;
use webdesk::{
    bridge::{self, Call, Session},
    library::App,
};
use wry::{NewWindowResponse, Rect, WebView, WebViewBuilder};

// Object URLs are scoped to one application and must never become documents.
fn local_blob_url(uri: &str, origin: &str) -> bool {
    uri.strip_prefix(&format!("blob:{origin}/"))
        .is_some_and(|token| Uuid::parse_str(token).is_ok())
}

#[cfg(target_os = "linux")]
fn blob_download_script(origin: &str) -> String {
    format!(
        r#"(()=>{{
    const origin={};
    if(window!==window.top||!location.href.startsWith(origin+'/'))return;
    const send=window.ipc.postMessage.bind(window.ipc);
    addEventListener('click',event=>{{
        const link=event.target.closest?.('a[download]');
        if(!(link instanceof HTMLAnchorElement)||!link.href.startsWith('blob:'+origin+'/'))return;
        event.preventDefault();
        send(JSON.stringify({{__webdeskDownload:{{uri:link.href,name:link.download}}}}));
    }},true);
    }})();"#,
        serde_json::to_string(origin).expect("origin string")
    )
}

#[cfg(target_os = "linux")]
#[derive(Clone, Default)]
struct NativeDownloads {
    view: std::rc::Rc<std::cell::RefCell<Option<gtk::glib::WeakRef<webkit2gtk::WebView>>>>,
    names: std::rc::Rc<std::cell::RefCell<std::collections::HashMap<String, String>>>,
}

#[cfg(target_os = "linux")]
impl NativeDownloads {
    // Private transport for an existing <a download>, not a filesystem API.
    fn request(&self, origin: &str, body: &str, session: &Session) -> bool {
        #[derive(serde::Deserialize)]
        struct Message {
            #[serde(rename = "__webdeskDownload")]
            download: Download,
        }
        #[derive(serde::Deserialize)]
        struct Download {
            uri: String,
            name: String,
        }
        let Ok(Message { download }) = serde_json::from_str::<Message>(body) else {
            return false;
        };
        if !session.active.load(std::sync::atomic::Ordering::SeqCst)
            || !bridge::authorized(origin, &session.origin)
            || !local_blob_url(&download.uri, &session.origin)
            || self.names.borrow().len() >= 16
        {
            return true;
        }
        let name = if download.name.is_empty()
            || download.name.len() > 255
            || download.name.contains(['/', '\\', ':'])
            || download.name.chars().any(char::is_control)
            || matches!(download.name.as_str(), "." | "..")
        {
            "export.bin".into()
        } else {
            download.name
        };
        self.names.borrow_mut().insert(download.uri.clone(), name);
        download_blob_navigation(&download.uri, &session.origin, &self.view);
        true
    }

    fn suggest_name(&self, uri: &str, destination: &mut PathBuf) {
        if let Some(name) = self.names.borrow_mut().remove(uri) {
            destination.set_file_name(name);
        } else if destination.extension().is_none() {
            destination.set_file_name("export.bin");
        }
    }
}

#[cfg(target_os = "linux")]
fn download_blob_navigation(
    uri: &str,
    origin: &str,
    view: &std::cell::RefCell<Option<gtk::glib::WeakRef<webkit2gtk::WebView>>>,
) -> bool {
    use webkit2gtk::WebViewExt;
    if !local_blob_url(uri, origin) {
        return false;
    }
    if let Some(view) = view.borrow().as_ref().and_then(|v| v.upgrade())
        && view
            .uri()
            .is_some_and(|uri| bridge::authorized(&uri, origin))
    {
        // Download explicitly, but never allow Blob navigation.
        view.download_uri(uri);
    }
    true
}

fn save_blob(session: &Session, uri: &str, destination: &mut PathBuf) -> bool {
    use std::sync::atomic::Ordering;
    if !session.active.load(Ordering::SeqCst) || !local_blob_url(uri, &session.origin) {
        return false;
    }
    let name = destination
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("export.bin");
    let Some(path) = rfd::FileDialog::new()
        .set_title("Enregistrer le fichier exporté")
        .set_file_name(name)
        .save_file()
    else {
        return false;
    };
    // A native dialog can run a nested event loop. Revocation still wins.
    if !session.active.load(Ordering::SeqCst) {
        return false;
    }
    *destination = path;
    true
}

#[cfg(target_os = "macos")]
use wry::{WebViewBuilderExtDarwin, WebViewExtMacOS};
#[cfg(target_os = "linux")]
use {gtk::prelude::*, tao::platform::unix::WindowExtUnix, wry::WebViewBuilderExtUnix};

pub fn autoreleasepool<T>(f: impl FnOnce() -> T) -> T {
    #[cfg(target_os = "macos")]
    {
        objc2::rc::autoreleasepool(|_| f())
    }
    #[cfg(not(target_os = "macos"))]
    {
        f()
    }
}

pub fn prepare_container(window: &Window) {
    #[cfg(target_os = "linux")]
    {
        let fixed = gtk::Fixed::new();
        window
            .default_vbox()
            .expect("Tao GTK container")
            .pack_start(&fixed, true, true, 0);
        fixed.show_all();
    }
    #[cfg(not(target_os = "linux"))]
    let _ = window;
}

pub fn build_child<'a>(builder: WebViewBuilder<'a>, window: &'a Window) -> wry::Result<WebView> {
    #[cfg(target_os = "linux")]
    {
        let fixed = window
            .default_vbox()
            .expect("Tao GTK container")
            .children()
            .into_iter()
            .find_map(|w| w.downcast::<gtk::Fixed>().ok())
            .expect("WebDesk GTK container");
        builder.build_gtk(&fixed)
    }
    #[cfg(not(target_os = "linux"))]
    {
        builder.build_as_child(window)
    }
}

#[cfg(target_os = "linux")]
type CurrentSession = std::rc::Rc<std::cell::RefCell<Option<Arc<Session>>>>;
#[derive(Default)]
pub struct Profiles {
    #[cfg(target_os = "linux")]
    entries: std::collections::HashMap<Uuid, (wry::WebContext, CurrentSession)>,
}

#[cfg(target_os = "linux")]
pub fn profile_path(root: &std::path::Path, id: Uuid) -> PathBuf {
    root.join("browser-profiles").join(id.to_string())
}

#[cfg(target_os = "linux")]
impl Profiles {
    // Reuse one context per application, including across close/update/reopen.
    // Never let two WebKit network processes own the same profile directory.
    fn context(
        &mut self,
        root: &std::path::Path,
        id: Uuid,
        session: Arc<Session>,
        worker: SyncSender<Job>,
    ) -> Result<&mut wry::WebContext, Box<dyn std::error::Error>> {
        use wry::WebContextExt;
        if let std::collections::hash_map::Entry::Vacant(entry) = self.entries.entry(id) {
            let path = profile_path(root, id);
            std::fs::create_dir_all(&path)?;
            let mut context = wry::WebContext::new(Some(path));
            let current: CurrentSession = Default::default();
            let route = current.clone();
            context.register_uri_scheme("webdesk", move |_, request, responder| {
                let session = route.borrow().clone();
                if let Some(session) = session {
                    if let Err(e) = worker.try_send(Job::Resource {
                        session,
                        uri: request.uri().to_string(),
                        responder,
                    }) {
                        let job = match e {
                            std::sync::mpsc::TrySendError::Full(j)
                            | std::sync::mpsc::TrySendError::Disconnected(j) => j,
                        };
                        if let Job::Resource { responder, .. } = job {
                            responder.respond(wry::http::Response::new(b"Service occupe".to_vec()));
                        }
                    }
                } else {
                    responder.respond(wry::http::Response::new(b"Session fermee".to_vec()));
                }
            })?;
            entry.insert((context, current));
        }
        let (context, current) = self.entries.get_mut(&id).expect("profile inserted");
        *current.borrow_mut() = Some(session);
        Ok(context)
    }

    pub fn remove(&mut self, root: &std::path::Path, id: Uuid, proxy: EventLoopProxy<Event>) {
        use {
            webkit2gtk::{WebContextExt, WebsiteDataManagerExtManual, WebsiteDataTypes},
            wry::WebContextExt as _,
        };
        // Keep the context alive until WebKit has acknowledged clearing all
        // persistent website data. FinishDelete is sent only after this barrier.
        let (context, current) = self.entries.entry(id).or_insert_with(|| {
            (
                wry::WebContext::new(Some(profile_path(root, id))),
                Default::default(),
            )
        });
        *current.borrow_mut() = None;
        let Some(manager) = context.context().website_data_manager() else {
            let _ = proxy.send_event(Event::StoreRemoved(
                id,
                Some("Gestionnaire WebKit absent".into()),
            ));
            return;
        };
        manager.clear(
            WebsiteDataTypes::all(),
            gtk::glib::TimeSpan(0),
            None::<&gtk::gio::Cancellable>,
            move |result| {
                let _ = proxy.send_event(Event::LinuxStoreCleared(
                    id,
                    result.err().map(|e| e.to_string()),
                ));
            },
        );
    }

    pub fn finish_remove(&mut self, root: &std::path::Path, id: Uuid) -> std::io::Result<()> {
        self.entries.remove(&id);
        match std::fs::remove_dir_all(profile_path(root, id)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }
}
pub struct Instance {
    pub view: WebView,
    pub session: Arc<Session>,
    pub generation: Uuid,
}
pub fn bounds(window: &Window, left: f64) -> Rect {
    let size = window.inner_size().to_logical::<f64>(window.scale_factor());
    #[cfg(target_os = "linux")]
    let menu_height = window
        .default_vbox()
        .map(|vbox| {
            vbox.children()
                .into_iter()
                .filter(|widget| !widget.is::<gtk::Fixed>() && widget.is_visible())
                .map(|widget| widget.allocated_height().max(widget.preferred_height().1) as f64)
                .sum::<f64>()
        })
        .unwrap_or(0.0);
    #[cfg(not(target_os = "linux"))]
    let menu_height = 0.0;
    Rect {
        position: wry::dpi::LogicalPosition::new(left, 0.0).into(),
        size: wry::dpi::LogicalSize::new(
            (size.width - left).max(1.0),
            (size.height - menu_height).max(1.0),
        )
        .into(),
    }
}
// Native construction keeps the platform profile and routing inputs explicit.
#[allow(clippy::too_many_arguments)]
pub fn open(
    window: &Window,
    app: &App,
    root: &std::path::Path,
    profiles: &mut Profiles,
    left: f64,
    worker: SyncSender<Job>,
    proxy: EventLoopProxy<Event>,
    smoke_phase: Option<u32>,
) -> Result<Instance, Box<dyn std::error::Error>> {
    let origin = format!("webdesk://{}", app.id);
    let base = root.join("apps").join(app.id.to_string());
    let session = Arc::new(Session {
        source: base.join("revisions").join(app.revision.to_string()),
        data: base.join("data"),
        database: base.join("documents.sqlite"),
        origin: origin.clone(),
        active: AtomicBool::new(true),
        gate: Mutex::new(()),
    });
    let generation = Uuid::new_v4();
    let id = app.id;
    let ipc = session.clone();
    let tx = worker.clone();
    let protocol = session.clone();
    let allowed = origin.clone();
    let navigation_session = session.clone();
    let download_session = session.clone();
    #[cfg(target_os = "linux")]
    let native_downloads = NativeDownloads::default();
    #[cfg(target_os = "linux")]
    let navigation_view = native_downloads.view.clone();
    #[cfg(target_os = "linux")]
    let native_view_handle = native_downloads.view.clone();
    #[cfg(target_os = "linux")]
    let download_state = native_downloads.clone();
    let retire_proxy = proxy.clone();
    let mut init = format!(
        "{}\n{}",
        include_str!("../assets/api.js"),
        include_str!("../assets/native.js").replace(
            "__WEBDESK_ALLOWED__",
            &format!(
                "(location.protocol==='webdesk:' && location.hostname==={})",
                serde_json::to_string(&id.to_string())?
            )
        )
    );
    #[cfg(target_os = "linux")]
    init.push_str(&blob_download_script(&origin));
    if let Some(smoke_phase) = smoke_phase {
        init.push_str(&format!("window.__webdeskSmokePhase={smoke_phase};"));
        init.push_str(include_str!("../assets/smoke.js"));
    }
    #[cfg(target_os = "macos")]
    let builder = {
        let _ = profiles;
        WebViewBuilder::new().with_data_store_identifier(*id.as_bytes())
    };
    #[cfg(target_os = "linux")]
    let builder = WebViewBuilder::new_with_web_context(profiles.context(
        root,
        id,
        session.clone(),
        worker.clone(),
    )?);
    let builder = builder
        .with_bounds(bounds(window, left))
        .with_initialization_script(init)
        .with_devtools(true)
        .with_navigation_handler(move |u| {
            if navigation_session
                .active
                .load(std::sync::atomic::Ordering::SeqCst)
            {
                #[cfg(target_os = "linux")]
                if download_blob_navigation(&u, &allowed, &navigation_view) {
                    return false;
                }
                bridge::authorized(&u, &allowed)
            } else {
                u == "about:blank"
            }
        })
        .with_download_started_handler(move |uri, destination| {
            #[cfg(target_os = "linux")]
            {
                use webkit2gtk::WebViewExt;
                if download_state
                    .view
                    .borrow()
                    .as_ref()
                    .and_then(|v| v.upgrade())
                    .and_then(|view| view.uri())
                    .is_none_or(|uri| !bridge::authorized(&uri, &download_session.origin))
                {
                    return false;
                }
                download_state.suggest_name(&uri, destination);
            }
            save_blob(&download_session, &uri, destination)
        })
        .with_on_page_load_handler(move |event, url| {
            if matches!(event, wry::PageLoadEvent::Finished) && url == "about:blank" {
                let _ = retire_proxy.send_event(Event::Retired(generation));
            }
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_ipc_handler(move |r| {
            if r.body().len() > 48 * 1024 * 1024 {
                return;
            }
            #[cfg(target_os = "linux")]
            if native_downloads.request(&r.uri().to_string(), r.body(), &ipc) {
                return;
            }
            if let Ok(call) = serde_json::from_str::<Call>(r.body()) {
                let cid = call.id;
                if tx
                    .try_send(Job::Api {
                        id,
                        generation,
                        session: ipc.clone(),
                        origin: r.uri().to_string(),
                        call,
                    })
                    .is_err()
                {
                    let _ = proxy.send_event(Event::Reply {
                        id,
                        generation,
                        reply: bridge::reply(
                            cid,
                            Err(webdesk::error::invalid("Trop d’opérations en attente")),
                        ),
                    });
                }
            }
        });
    #[cfg(target_os = "macos")]
    let builder = builder.with_asynchronous_custom_protocol(
        "webdesk".into(),
        move |_, request, responder| {
            let job = Job::Resource {
                session: protocol.clone(),
                uri: request.uri().to_string(),
                responder,
            };
            if let Err(e) = worker.try_send(job)
                && let Job::Resource { responder, .. } = match e {
                    std::sync::mpsc::TrySendError::Full(j)
                    | std::sync::mpsc::TrySendError::Disconnected(j) => j,
                }
            {
                responder.respond(wry::http::Response::new(b"Service occupe".to_vec()));
            }
        },
    );
    #[cfg(target_os = "linux")]
    let _ = protocol;
    let view = build_child(builder.with_url(format!("{origin}/index.html")), window)?;
    #[cfg(target_os = "linux")]
    {
        use wry::WebViewExtUnix;
        *native_view_handle.borrow_mut() = Some(view.webview().downgrade());
        disable_page_cache(&view);
    }
    Ok(Instance {
        view,
        session,
        generation,
    })
}
pub fn resource(session: &Session, uri: &str) -> wry::http::Response<Vec<u8>> {
    let result = (|| -> webdesk::error::Result<(PathBuf, Vec<u8>)> {
        let _guard = session
            .gate
            .lock()
            .map_err(|_| webdesk::error::invalid("Session indisponible"))?;
        if !session.active.load(std::sync::atomic::Ordering::SeqCst)
            || !bridge::authorized(uri, &session.origin)
        {
            return Err(webdesk::error::invalid("Origine interdite"));
        }
        let url = url::Url::parse(uri).map_err(|_| webdesk::error::invalid("URL invalide"))?;
        let path = percent_encoding::percent_decode_str(url.path().trim_start_matches('/'))
            .decode_utf8()
            .map_err(|_| webdesk::error::invalid("Chemin UTF-8 invalide"))?;
        let path = if path.is_empty() {
            "index.html"
        } else {
            path.as_ref()
        };
        let p = webdesk::files::confined(&session.source, path)?;
        if std::fs::metadata(&p)?.len() > webdesk::files::MAX_FILE {
            return Err(webdesk::error::invalid("Ressource supérieure à 32 Mio"));
        }
        let bytes = std::fs::read(&p)?;
        Ok((p, bytes))
    })();
    let (status, mime, body) = match result {
        Ok((p, b)) => (
            200,
            mime_guess::from_path(p).first_or_octet_stream().to_string(),
            b,
        ),
        Err(e) => {
            let message = e
                .to_string()
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;");
            (404,"text/html; charset=utf-8".into(),format!("<!doctype html><html lang=fr><meta charset=utf-8><title>Erreur de chargement</title><body style='font:16px system-ui;padding:40px;color-scheme:light dark'><h1>Impossible de charger cette page</h1><p>{message}</p><button onclick='location.reload()'>Réessayer</button></body></html>").into_bytes())
        }
    };
    let mut response = wry::http::Response::new(body);
    *response.status_mut() = wry::http::StatusCode::from_u16(status)
        .unwrap_or(wry::http::StatusCode::INTERNAL_SERVER_ERROR);
    response.headers_mut().insert(
        "content-type",
        mime.parse().unwrap_or(wry::http::HeaderValue::from_static(
            "application/octet-stream",
        )),
    );
    response.headers_mut().insert(
        "content-security-policy",
        wry::http::HeaderValue::from_static("frame-src 'none'; object-src 'none'; base-uri 'self'"),
    );
    response.headers_mut().insert(
        "x-content-type-options",
        wry::http::HeaderValue::from_static("nosniff"),
    );
    response
}

/// Wry already uses the private WK inspector API on macOS. Keep its panel
/// detached: docking into the shared parent NSView can cover the library UI.
#[cfg(target_os = "macos")]
pub fn detach_inspector(view: &WebView) {
    use objc2::{msg_send, rc::Retained, runtime::AnyObject};
    unsafe {
        let inspector: Retained<AnyObject> = msg_send![&view.webview(), _inspector];
        let supported: bool = msg_send![&inspector, respondsToSelector: objc2::sel!(detach)];
        if supported {
            let _: () = msg_send![&inspector, detach];
        }
    }
}

/// Native regression check used by the graphical smoke scenario.
#[cfg(target_os = "macos")]
pub fn inspector_is_detached(view: &WebView) -> bool {
    use objc2::{msg_send, rc::Retained, runtime::AnyObject};
    unsafe {
        let inspector: Retained<AnyObject> = msg_send![&view.webview(), _inspector];
        let supported: bool =
            msg_send![&inspector, respondsToSelector: objc2::sel!(inspectorWebView)];
        if !supported {
            return false;
        }
        let frontend: Option<Retained<AnyObject>> = msg_send![&inspector, inspectorWebView];
        let Some(frontend) = frontend else {
            return false;
        };
        let window: Option<Retained<AnyObject>> = msg_send![&frontend, window];
        window.is_some_and(|window| {
            Retained::as_ptr(&window).cast::<()>()
                != Retained::as_ptr(&view.ns_window()).cast::<()>()
        })
    }
}

#[cfg(target_os = "linux")]
pub fn detach_inspector(view: &WebView) {
    use {
        webkit2gtk::{WebInspectorExt, WebViewExt},
        wry::WebViewExtUnix,
    };
    if let Some(inspector) = view.webview().inspector() {
        inspector.detach();
    }
}

#[cfg(target_os = "linux")]
pub fn inspector_is_detached(view: &WebView) -> bool {
    use {
        webkit2gtk::{WebInspectorExt, WebViewExt},
        wry::WebViewExtUnix,
    };
    view.webview().inspector().is_some_and(|i| !i.is_attached())
}

// Cached documents keep localStorage listeners alive. A close navigation must
// actually release the old document so WebKit commits the last listener's store.
#[cfg(target_os = "linux")]
fn disable_page_cache(view: &WebView) {
    use {
        webkit2gtk::{SettingsExt, WebViewExt},
        wry::WebViewExtUnix,
    };
    if let Some(settings) = WebViewExt::settings(&view.webview()) {
        settings.set_enable_page_cache(false);
    }
}

#[cfg(target_os = "linux")]
impl Profiles {
    /// Round-trip to each NetworkProcess after the last document was released.
    /// This is not a public flush API: WebKit commits on listener disconnect.
    pub fn shutdown_barrier(&self, proxy: EventLoopProxy<Event>) {
        use {webkit2gtk::WebContextExt, wry::WebContextExt as _};
        let remaining = std::rc::Rc::new(std::cell::Cell::new(self.entries.len()));
        let error = std::rc::Rc::new(std::cell::RefCell::new(None));
        if self.entries.is_empty() {
            let _ = proxy.send_event(Event::LinuxShutdownReady(None));
        }
        for (context, _) in self.entries.values() {
            let remaining = remaining.clone();
            let error = error.clone();
            let proxy = proxy.clone();
            if let Some(manager) = context.context().website_data_manager() {
                storage_barrier(&manager, move |result| {
                    if let Err(e) = result {
                        *error.borrow_mut() = Some(e);
                    }
                    remaining.set(remaining.get() - 1);
                    if remaining.get() == 0 {
                        let _ =
                            proxy.send_event(Event::LinuxShutdownReady(error.borrow_mut().take()));
                    }
                });
            } else {
                remaining.set(remaining.get() - 1);
                *error.borrow_mut() = Some("Gestionnaire WebKit absent".into());
                if remaining.get() == 0 {
                    let _ = proxy.send_event(Event::LinuxShutdownReady(error.borrow_mut().take()));
                }
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn storage_barrier(
    manager: &webkit2gtk::WebsiteDataManager,
    done: impl FnOnce(Result<(), String>) + 'static,
) {
    use webkit2gtk::{WebsiteDataManagerExt, WebsiteDataTypes};
    manager.fetch(
        WebsiteDataTypes::LOCAL_STORAGE | WebsiteDataTypes::INDEXEDDB_DATABASES,
        None::<&gtk::gio::Cancellable>,
        move |result| done(result.map(|_| ()).map_err(|e| e.to_string())),
    );
}

/// Explicitly separate processes must be used for write and read. These modes
/// never open the user's library and refuse to write into a nonempty directory.
#[cfg(target_os = "linux")]
pub fn profile_smoke(
    root: &std::path::Path,
    write: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    use tao::{
        event::{Event as TaoEvent, WindowEvent},
        event_loop::{ControlFlow, EventLoopBuilder},
        platform::run_return::EventLoopExtRunReturn,
        window::WindowBuilder,
    };
    const MARKER: &str = "webdesk-profile-persistence-v1";
    if write {
        std::fs::create_dir_all(root)?;
        if std::fs::read_dir(root)?.next().is_some() {
            return Err("Le dossier du test doit être vide".into());
        }
        std::fs::write(root.join(".webdesk-profile-smoke"), MARKER)?;
    } else if std::fs::read_to_string(root.join(".webdesk-profile-smoke"))? != MARKER {
        return Err("Dossier de test WebDesk invalide".into());
    }
    #[derive(Clone, Copy)]
    enum SmokeEvent {
        Result(bool),
        Retired,
        Stored(bool),
    }
    let mut event_loop = EventLoopBuilder::<SmokeEvent>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title("WebDesk profile persistence test")
        .build(&event_loop)?;
    prepare_container(&window);
    let mut context = wry::WebContext::new(Some(root.join("browser")));
    let script = format!(
        r#"<!doctype html><meta charset=utf-8><script>
    (async()=>{{try{{
        const expected='{MARKER}';
        const database=await new Promise((resolve,reject)=>{{const r=indexedDB.open('restart-test',1);r.onupgradeneeded=()=>r.result.createObjectStore('values');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}});
        if ({write}) {{
            localStorage.setItem('restart-test',expected);
            await new Promise((resolve,reject)=>{{const t=database.transaction('values','readwrite');t.objectStore('values').put(expected,'marker');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);}});
        }} else {{
            const actual=await new Promise((resolve,reject)=>{{const r=database.transaction('values').objectStore('values').get('marker');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}});
            const local=localStorage.getItem('restart-test');
            if(actual!==expected||local!==expected)throw Error('persistent data missing: localStorage='+JSON.stringify(local)+', IndexedDB='+JSON.stringify(actual));
        }}
        database.close();window.ipc.postMessage('PASS');
    }}catch(e){{window.ipc.postMessage('FAIL: '+e.message);}}}})();</script>"#
    );
    let proxy = event_loop.create_proxy();
    let timeout_proxy = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30));
        let _ = timeout_proxy.send_event(SmokeEvent::Stored(false));
    });
    let retire_proxy = proxy.clone();
    let view = build_child(
        WebViewBuilder::new_with_web_context(&mut context)
            .with_bounds(bounds(&window, 0.))
            .with_navigation_handler(|url| {
                matches!(
                    url.as_str(),
                    "webdesk-profile-test://localhost/" | "about:blank"
                )
            })
            .with_on_page_load_handler(move |event, url| {
                if matches!(event, wry::PageLoadEvent::Finished) && url == "about:blank" {
                    let _ = retire_proxy.send_event(SmokeEvent::Retired);
                }
            })
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_custom_protocol("webdesk-profile-test".into(), move |_, _| {
                wry::http::Response::builder()
                    .header("Content-Type", "text/html; charset=utf-8")
                    .body(std::borrow::Cow::Owned(script.clone().into_bytes()))
                    .expect("static response")
            })
            .with_ipc_handler(move |request| {
                let ok = request.uri() == "webdesk-profile-test://localhost/"
                    && request.body() == "PASS";
                if !ok {
                    eprintln!("PROFILE_PERSISTENCE_DETAIL: {}", request.body());
                }
                let _ = proxy.send_event(SmokeEvent::Result(ok));
            })
            .with_url("webdesk-profile-test://localhost/"),
        &window,
    )?;
    disable_page_cache(&view);
    let mut view = Some(view);
    use {webkit2gtk::WebContextExt, wry::WebContextExt as _};
    let manager = context
        .context()
        .website_data_manager()
        .ok_or("Gestionnaire WebKit absent")?;
    let barrier_proxy = event_loop.create_proxy();
    let mut passed = false;
    event_loop.run_return(|event, _, control| {
        *control = ControlFlow::Wait;
        match event {
            TaoEvent::UserEvent(SmokeEvent::Result(ok)) => {
                passed = ok;
                if view
                    .as_ref()
                    .is_none_or(|v| v.load_url("about:blank").is_err())
                {
                    passed = false;
                    *control = ControlFlow::Exit;
                }
            }
            TaoEvent::UserEvent(SmokeEvent::Retired) => {
                drop(view.take());
                let proxy = barrier_proxy.clone();
                storage_barrier(&manager, move |result| {
                    if let Err(error) = &result {
                        eprintln!("PROFILE_SHUTDOWN_DETAIL: {error}");
                    }
                    let _ = proxy.send_event(SmokeEvent::Stored(result.is_ok()));
                });
            }
            TaoEvent::UserEvent(SmokeEvent::Stored(ok)) => {
                passed &= ok;
                *control = ControlFlow::Exit;
            }
            TaoEvent::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control = ControlFlow::Exit,
            _ => {}
        }
    });
    drop(view);
    drop(context);
    println!(
        "PROFILE_{}: {}",
        if write { "WRITE" } else { "READ_AFTER_RESTART" },
        if passed { "PASS" } else { "FAIL" }
    );
    if passed {
        Ok(())
    } else {
        Err("Échec du test de persistance navigateur".into())
    }
}

#[cfg(test)]
mod download_tests {
    use super::*;

    const ORIGIN: &str = "webdesk://11111111-1111-4111-8111-111111111111";
    const TOKEN: &str = "22222222-2222-4222-8222-222222222222";

    #[test]
    fn blob_downloads_are_application_scoped() {
        assert!(local_blob_url(&format!("blob:{ORIGIN}/{TOKEN}"), ORIGIN));
        for uri in [
            format!("{ORIGIN}/{TOKEN}"),
            format!("blob:https://example.com/{TOKEN}"),
            format!("blob:null/{TOKEN}"),
            format!("blob:{ORIGIN}.evil/{TOKEN}"),
            format!("blob:{ORIGIN}:80/{TOKEN}"),
            format!("blob:{ORIGIN}/{TOKEN}/more"),
            format!("blob:{ORIGIN}/{TOKEN}?query"),
            format!("blob:{ORIGIN}/{TOKEN}#fragment"),
            format!("blob:{ORIGIN}/../{TOKEN}"),
            format!("blob:webdesk://user@11111111-1111-4111-8111-111111111111/{TOKEN}"),
            format!("blob:webdesk://33333333-3333-4333-8333-333333333333/{TOKEN}"),
            "data:audio/wav;base64,UklGRg==".into(),
        ] {
            assert!(!local_blob_url(&uri, ORIGIN), "accepted {uri}");
        }
    }

    #[test]
    fn revoked_or_foreign_downloads_never_open_a_dialog() {
        let session = Session {
            source: PathBuf::new(),
            data: PathBuf::new(),
            database: PathBuf::new(),
            origin: ORIGIN.into(),
            active: AtomicBool::new(false),
            gate: Mutex::new(()),
        };
        let mut destination = PathBuf::from("unchanged.wav");
        assert!(!save_blob(
            &session,
            &format!("blob:{ORIGIN}/{TOKEN}"),
            &mut destination
        ));
        session
            .active
            .store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(!save_blob(
            &session,
            "https://example.com/audio.wav",
            &mut destination
        ));
        assert_eq!(destination, PathBuf::from("unchanged.wav"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn download_metadata_is_scoped_and_never_a_path() {
        let session = Session {
            source: PathBuf::new(),
            data: PathBuf::new(),
            database: PathBuf::new(),
            origin: ORIGIN.into(),
            active: AtomicBool::new(true),
            gate: Mutex::new(()),
        };
        let downloads = NativeDownloads::default();
        let uri = format!("blob:{ORIGIN}/{TOKEN}");
        for name in [
            "../outside.wav",
            "/tmp/outside.wav",
            "C:\\outside.wav",
            "..",
            ".",
            "",
            "nul\0.wav",
            "line\nbreak.wav",
        ] {
            let message =
                serde_json::json!({"__webdeskDownload":{"uri":uri,"name":name}}).to_string();
            assert!(downloads.request(ORIGIN, &message, &session));
            let mut suggested = PathBuf::from("/unchanged/directory/original");
            downloads.suggest_name(&uri, &mut suggested);
            assert_eq!(suggested, PathBuf::from("/unchanged/directory/export.bin"));
        }
        let message = serde_json::json!({"__webdeskDownload":{"uri":uri,"name":"sans-titre.wav"}})
            .to_string();
        assert!(downloads.request("https://evil.invalid", &message, &session));
        assert!(downloads.names.borrow().is_empty());
        session.close();
        assert!(downloads.request(ORIGIN, &message, &session));
        assert!(downloads.names.borrow().is_empty());
    }

    /// Explicit opt-in GUI regression, writes only inside a fresh temp directory.
    /// No Save dialog is opened: the fixture supplies its own destination callback.
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "requires a GTK graphical session"]
    fn native_blob_download_lifecycle_smoke() {
        use std::{
            cell::Cell,
            rc::Rc,
            time::{Duration, Instant},
        };
        use wry::{WebContextExt, WebViewExtUnix};
        gtk::init().expect("GTK graphical session");
        let root = tempfile::tempdir().unwrap();
        let mut context = wry::WebContext::new(Some(root.path().join("profile")));
        context
            .register_uri_scheme("webdesk", |_, _, responder| {
                responder.respond(
                    wry::http::Response::builder()
                        .header("Content-Type", "text/html")
                        .header(
                            "Content-Security-Policy",
                            "frame-src 'none'; object-src 'none'",
                        )
                        .body(b"<!doctype html><title>Blob fixture</title>".to_vec())
                        .unwrap(),
                );
            })
            .unwrap();
        let container = gtk::Box::new(gtk::Orientation::Vertical, 0);
        let window = gtk::Window::new(gtk::WindowType::Toplevel);
        window.add(&container);
        window.show_all();
        let loaded = Rc::new(Cell::new(false));
        let completed = Rc::new(Cell::new(0));
        let started = Rc::new(Cell::new(0));
        let released = Rc::new(Cell::new(false));
        struct Released(Rc<Cell<bool>>);
        impl Drop for Released {
            fn drop(&mut self) {
                self.0.set(true);
            }
        }
        let probe = Released(released.clone());
        let retired = WebViewBuilder::new_with_web_context(&mut context)
            .with_download_started_handler(move |_, _| {
                let _ = &probe;
                false
            })
            .build_gtk(&container)
            .unwrap();
        drop(retired);
        assert!(released.get(), "destroyed view retained context callback");

        let native = Rc::new(std::cell::RefCell::new(None));
        let nav = native.clone();
        let ready = loaded.clone();
        let starts = started.clone();
        let done = completed.clone();
        let output = root.path().join("export.wav");
        let target = output.clone();
        let executed = Rc::new(Cell::new(false));
        let execution = executed.clone();
        let view = WebViewBuilder::new_with_web_context(&mut context)
            .with_ipc_handler(move |_| execution.set(true))
            .with_navigation_handler(move |uri| {
                !download_blob_navigation(&uri, ORIGIN, &nav) && bridge::authorized(&uri, ORIGIN)
            })
            .with_on_page_load_handler(move |event, _| {
                if matches!(event, wry::PageLoadEvent::Finished) {
                    ready.set(true);
                }
            })
            .with_download_started_handler(move |uri, destination| {
                assert!(local_blob_url(&uri, ORIGIN), "unexpected object URL: {uri}");
                starts.set(starts.get() + 1);
                eprintln!("Blob suggested filename: {:?}", destination.file_name());
                *destination = if starts.get() == 1 {
                    target.clone()
                } else {
                    target.with_extension("html")
                };
                true
            })
            .with_download_completed_handler(move |uri, _, success| {
                assert!(success, "native download failed: {uri}");
                done.set(done.get() + 1);
            })
            .with_url(format!("{ORIGIN}/index.html"))
            .build_gtk(&container)
            .unwrap();
        *native.borrow_mut() = Some(view.webview().downgrade());
        fn pump_until(done: impl Fn() -> bool) {
            let deadline = Instant::now() + Duration::from_secs(20);
            while !done() {
                assert!(Instant::now() < deadline, "native download smoke timed out");
                while gtk::events_pending() {
                    gtk::main_iteration_do(false);
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        pump_until(|| loaded.get());
        view.evaluate_script("const blob=new Blob(['RIFF-native-blob-test'],{type:'audio/wav'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='export.wav'; document.body.append(a); a.click();").unwrap();
        pump_until(|| completed.get() == 1);
        assert_eq!(
            started.get(),
            1,
            "duplicate download callback after profile reuse"
        );
        assert_eq!(std::fs::read(&output).unwrap(), b"RIFF-native-blob-test");
        assert_eq!(view.url().unwrap(), format!("{ORIGIN}/index.html"));
        view.evaluate_script("location.href=URL.createObjectURL(new Blob(['<script>window.ipc.postMessage(\"EXECUTED\")</script>'],{type:'text/html'}));").unwrap();
        pump_until(|| completed.get() == 2);
        assert_eq!(started.get(), 2);
        assert!(!executed.get(), "executable Blob became a document");
        assert_eq!(view.url().unwrap(), format!("{ORIGIN}/index.html"));
        assert!(
            std::fs::read_to_string(output.with_extension("html"))
                .unwrap()
                .contains("EXECUTED")
        );
        drop(view);
        window.close();
    }

    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "requires a GTK graphical session"]
    fn native_bitstudio_modules_and_export_smoke() {
        use std::{
            cell::Cell,
            rc::Rc,
            time::{Duration, Instant},
        };
        use wry::{WebContextExt, WebViewExtUnix};
        gtk::init().expect("GTK graphical session");
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        let session = Arc::new(Session {
            source: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("demo/bitstudio"),
            data: data.clone(),
            database: root.path().join("documents.sqlite"),
            origin: ORIGIN.into(),
            active: AtomicBool::new(true),
            gate: Mutex::new(()),
        });
        let mut context = wry::WebContext::new(Some(root.path().join("profile")));
        let protocol = session.clone();
        context
            .register_uri_scheme("webdesk", move |_, request, responder| {
                responder.respond(resource(&protocol, &request.uri().to_string()));
            })
            .unwrap();
        let container = gtk::Box::new(gtk::Orientation::Vertical, 0);
        let window = gtk::Window::new(gtk::WindowType::Toplevel);
        window.add(&container);
        window.show_all();
        let downloads = NativeDownloads::default();
        let native = downloads.view.clone();
        let ipc_downloads = downloads.clone();
        let nav = native.clone();
        let ipc_view = native.clone();
        let ready = Rc::new(Cell::new(false));
        let ready_ipc = ready.clone();
        let completed = Rc::new(Cell::new(false));
        let complete = completed.clone();
        let errors = Rc::new(std::cell::RefCell::new(Vec::<String>::new()));
        let ipc_errors = errors.clone();
        let native_errors = errors.clone();
        let output = root.path().join("native-export.wav");
        let target = output.clone();
        let mut init = format!(
            "{}\n{}\n{}",
            include_str!("../assets/api.js"),
            include_str!("../assets/native.js").replace(
                "__WEBDESK_ALLOWED__",
                &format!("location.href.startsWith('{}'+ '/')", ORIGIN)
            ),
            "addEventListener('error', e => window.ipc.postMessage('SMOKE_ERROR:'+e.message)); addEventListener('unhandledrejection', e => window.ipc.postMessage('SMOKE_ERROR:'+String(e.reason))); setInterval(()=>{if(document.querySelectorAll('.note-cell').length===416&&!document.getElementById('save').disabled)window.ipc.postMessage('SMOKE_READY');},50);"
        );
        init.push_str(&blob_download_script(ORIGIN));
        let view = WebViewBuilder::new_with_web_context(&mut context)
            .with_initialization_script(init)
            .with_navigation_handler(move |uri| {
                !download_blob_navigation(&uri, ORIGIN, &nav) && bridge::authorized(&uri, ORIGIN)
            })
            .with_ipc_handler(move |request| {
                if ipc_downloads.request(&request.uri().to_string(), request.body(), &session) {
                    return;
                }
                if request.body() == "SMOKE_READY" {
                    ready_ipc.set(true);
                    return;
                }
                if request.body().starts_with("SMOKE_ERROR:") {
                    ipc_errors.borrow_mut().push(request.body().clone());
                    return;
                }
                if let Ok(call) = serde_json::from_str::<Call>(request.body()) {
                    let reply =
                        bridge::reply(call.id, session.execute(&request.uri().to_string(), &call));
                    if let Some(error) = &reply.error {
                        ipc_errors.borrow_mut().push(error.clone());
                    }
                    if let Some(view) = ipc_view.borrow().as_ref().and_then(|view| view.upgrade()) {
                        use webkit2gtk::WebViewExt;
                        view.run_javascript(
                            &format!(
                                "window.__webdeskReply({})",
                                serde_json::to_string(&reply).unwrap()
                            ),
                            None::<&gtk::gio::Cancellable>,
                            |_| {},
                        );
                    }
                }
            })
            .with_download_started_handler(move |uri, destination| {
                if !local_blob_url(&uri, ORIGIN) {
                    native_errors
                        .borrow_mut()
                        .push(format!("Unexpected Blob origin: {uri}"));
                    return false;
                }
                downloads.suggest_name(&uri, destination);
                if destination.file_name().and_then(|name| name.to_str()) != Some("sans-titre.wav")
                {
                    native_errors
                        .borrow_mut()
                        .push(format!("Lost WAV filename: {destination:?}"));
                    return false;
                }
                *destination = target.clone();
                true
            })
            .with_download_completed_handler(move |_, _, success| complete.set(success))
            .with_url(format!("{ORIGIN}/index.html"))
            .build_gtk(&container)
            .unwrap();
        *native.borrow_mut() = Some(view.webview().downgrade());
        let pump_until = |done: &dyn Fn() -> bool| {
            let deadline = Instant::now() + Duration::from_secs(20);
            while !done() {
                assert!(
                    errors.borrow().is_empty(),
                    "native BitStudio errors: {:?}",
                    errors.borrow()
                );
                assert!(
                    Instant::now() < deadline,
                    "native BitStudio smoke timed out"
                );
                while gtk::events_pending() {
                    gtk::main_iteration_do(false);
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        };
        pump_until(&|| ready.get());
        // Exercise one grid note before checking the persisted project.
        view.evaluate_script("document.querySelector('.note-cell').click(); document.getElementById('save').click();").unwrap();
        pump_until(&|| data.join("composition.json").exists());
        let project: serde_json::Value =
            serde_json::from_slice(&std::fs::read(data.join("composition.json")).unwrap()).unwrap();
        assert_eq!(
            project["tracks"][0]["notes"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|note| !note.is_null())
                .count(),
            1
        );
        view.evaluate_script("document.getElementById('export-wav').click();")
            .unwrap();
        pump_until(&|| completed.get());
        let wav = std::fs::read(&output).unwrap();
        assert!(wav.len() > 44);
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(u16::from_le_bytes([wav[34], wav[35]]), 8);
        let exports: Vec<_> = std::fs::read_dir(data.join("exports")).unwrap().collect();
        assert_eq!(exports.len(), 1);
        assert_eq!(
            std::fs::read(exports[0].as_ref().unwrap().path()).unwrap(),
            wav
        );
        assert_eq!(view.url().unwrap(), format!("{ORIGIN}/index.html"));
        assert!(errors.borrow().is_empty());
        drop(view);
        window.close();
    }
}
