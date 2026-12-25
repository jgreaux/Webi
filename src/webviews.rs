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
                bridge::authorized(&u, &allowed)
            } else {
                u == "about:blank"
            }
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
    disable_page_cache(&view);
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
