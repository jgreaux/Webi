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
use wry::{
    NewWindowResponse, Rect, WebView, WebViewBuilder, WebViewBuilderExtDarwin, WebViewExtMacOS,
};
pub struct Instance {
    pub view: WebView,
    pub session: Arc<Session>,
    pub generation: Uuid,
}
pub fn bounds(window: &Window, left: f64) -> Rect {
    let size = window.inner_size().to_logical::<f64>(window.scale_factor());
    Rect {
        position: wry::dpi::LogicalPosition::new(left, 0.0).into(),
        size: wry::dpi::LogicalSize::new((size.width - left).max(1.0), size.height.max(1.0)).into(),
    }
}
pub fn open(
    window: &Window,
    app: &App,
    root: &std::path::Path,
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
    let view = WebViewBuilder::new()
        .with_data_store_identifier(*id.as_bytes())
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
        })
        .with_asynchronous_custom_protocol("webdesk".into(), move |_, request, responder| {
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
        })
        .with_url(format!("{origin}/index.html"))
        .build_as_child(window)?;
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
