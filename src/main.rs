#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
compile_error!("Le lanceur prend en charge macOS 14+ et Linux avec WebKitGTK.");
mod webviews;
use muda::{
    Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu,
    accelerator::{Accelerator, Code, Modifiers},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::{
        Arc,
        mpsc::{self},
    },
    thread,
};
use tao::{
    event::{Event as TaoEvent, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use uuid::Uuid;
use webdesk::{
    bridge::{self, Call, Reply, Session},
    error::{Result, invalid},
    library::{Catalogue, Library},
};
#[cfg(target_os = "macos")]
use wry::WebViewExtDarwin;
use wry::{NewWindowResponse, WebView, WebViewBuilder};

enum Event {
    Ui(Value),
    Catalogue(Catalogue),
    Done {
        action: String,
        id: Option<Uuid>,
        error: Option<String>,
        reopen: bool,
    },
    Reply {
        id: Uuid,
        generation: Uuid,
        reply: Reply,
    },
    DeleteStore(Uuid),
    #[cfg(target_os = "macos")]
    RemoveStore(Uuid),
    StoreRemoved(Uuid, Option<String>),
    #[cfg(target_os = "linux")]
    LinuxStoreCleared(Uuid, Option<String>),
    #[cfg(target_os = "linux")]
    LinuxShutdownReady(Option<String>),
    #[cfg(target_os = "linux")]
    LinuxShutdownTimeout,
    Retired(Uuid),
    SmokeComplete(bool),
    SmokeInspectorCheck,
    SmokeInspectorUi(bool),
    SmokeExit(bool),
}
enum Job {
    Ui {
        value: Value,
        reopen: bool,
    },
    Api {
        id: Uuid,
        generation: Uuid,
        session: Arc<Session>,
        origin: String,
        call: Call,
    },
    Resource {
        session: Arc<Session>,
        uri: String,
        responder: wry::RequestAsyncResponder,
    },
    FinishDelete(Uuid),
}
fn parse_id(v: &Value) -> Result<Uuid> {
    v.get("id")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("UUID absent"))
        .and_then(|s| Uuid::parse_str(s).map_err(|_| invalid("UUID invalide")))
}
fn run() -> std::result::Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "linux")]
    {
        let args: Vec<_> = std::env::args_os().collect();
        if let Some(mode) = args.get(1).and_then(|s| s.to_str())
            && matches!(mode, "--smoke-profile-write" | "--smoke-profile-read")
        {
            let path = args.get(2).ok_or("Dossier temporaire de test requis")?;
            return webviews::profile_smoke(std::path::Path::new(path), mode.ends_with("write"));
        }
    }
    // Never silently fall back to a shared WKWebsiteDataStore on older macOS.
    #[cfg(target_os = "macos")]
    {
        let os = std::process::Command::new("/usr/bin/sw_vers")
            .arg("-productVersion")
            .output()?;
        let major = String::from_utf8_lossy(&os.stdout)
            .split('.')
            .next()
            .unwrap_or("0")
            .parse::<u32>()?;
        if major < 14 {
            return Err(
                "WebDesk exige macOS 14 ou ultérieur pour isoler les données navigateur".into(),
            );
        }
    }
    let smoke = std::env::args().any(|s| s == "--smoke-test");
    let smoke_dir = if smoke {
        Some(tempfile::tempdir()?)
    } else {
        None
    };
    let root = directories::ProjectDirs::from("fr", "WebDesk", "WebDesk")
        .ok_or("Dossier de données indisponible")?
        .data_dir()
        .to_path_buf();
    let root = smoke_dir
        .as_ref()
        .map(|t| t.path().to_path_buf())
        .unwrap_or(root);
    let mut library = Library::load(root.clone())?;
    let initial = library.catalogue.clone();
    #[allow(unused_mut)]
    let mut event_loop = EventLoopBuilder::<Event>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let worker_proxy = proxy.clone();
    if smoke {
        let p = proxy.clone();
        thread::spawn(move || {
            thread::sleep(std::time::Duration::from_secs(40));
            let _ = p.send_event(Event::SmokeExit(false));
        });
    }
    let (tx, rx) = mpsc::sync_channel::<Job>(128);
    thread::Builder::new()
        .name("webdesk-storage".into())
        .spawn(move || {
            while let Ok(job) = rx.recv() {
                match job {
                    Job::Resource {
                        session,
                        uri,
                        responder,
                    } => webviews::autoreleasepool(|| {
                        responder.respond(webviews::resource(&session, &uri))
                    }),
                    Job::Api {
                        id,
                        generation,
                        session,
                        origin,
                        call,
                    } => {
                        let reply = bridge::reply(call.id, session.execute(&origin, &call));
                        if smoke
                            && call.scope == "fs"
                            && call.method == "writeFile"
                            && call.args.first() == Some(&json!("__smoke_result.json"))
                        {
                            let value = std::fs::read(session.data.join("__smoke_result.json"))
                                .ok()
                                .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
                            let ok = reply.error.is_none()
                                && value.as_ref().and_then(|v| v["ok"].as_bool()) == Some(true);
                            println!("NATIVE_SMOKE: {}", value.unwrap_or(Value::Null));
                            let _ = worker_proxy.send_event(Event::SmokeComplete(ok));
                        }
                        let _ = worker_proxy.send_event(Event::Reply {
                            id,
                            generation,
                            reply,
                        });
                    }
                    Job::FinishDelete(id) => {
                        let err = library.finish_delete(id).err().map(|e| e.to_string());
                        let _ =
                            worker_proxy.send_event(Event::Catalogue(library.catalogue.clone()));
                        let _ = worker_proxy.send_event(Event::Done {
                            action: "delete".into(),
                            id: Some(id),
                            error: err,
                            reopen: false,
                        });
                    }
                    Job::Ui { value, reopen } => {
                        let action = value["action"].as_str().unwrap_or("").to_string();
                        let mut id = parse_id(&value).ok();
                        let result = (|| -> Result<()> {
                            match action.as_str() {
                                "import" | "update" => {
                                    let Some(folder) = rfd::FileDialog::new()
                                        .set_title("Choisir un dossier contenant index.html")
                                        .pick_folder()
                                    else {
                                        return Ok(());
                                    };
                                    let a = library.import(
                                        &folder,
                                        if action == "update" {
                                            Some(parse_id(&value)?)
                                        } else {
                                            None
                                        },
                                    )?;
                                    id = Some(a.id);
                                }
                                "__smoke_update" if smoke => {
                                    let t = tempfile::tempdir()?;
                                    std::fs::write(
                                        t.path().join("index.html"),
                                        include_str!("../demo/notepad/index.html"),
                                    )?;
                                    std::fs::write(
                                        t.path().join("webdesk-local.js"),
                                        include_bytes!("../assets/webdesk-local.js"),
                                    )?;
                                    library.import(t.path(), Some(parse_id(&value)?))?;
                                }
                                "demo" => {
                                    let t = tempfile::tempdir()?;
                                    std::fs::write(
                                        t.path().join("index.html"),
                                        include_str!("../demo/notepad/index.html"),
                                    )?;
                                    std::fs::write(
                                        t.path().join("webdesk-local.js"),
                                        include_bytes!("../assets/webdesk-local.js"),
                                    )?;
                                    let a = library.import(t.path(), None)?;
                                    id = Some(a.id);
                                }
                                "pin" => library.pin(
                                    value["value"]
                                        .as_bool()
                                        .ok_or_else(|| invalid("Booléen attendu"))?,
                                )?,
                                "reorder" => {
                                    let ids = serde_json::from_value(value["ids"].clone())?;
                                    library.reorder(ids)?;
                                }
                                "up" | "down" => {
                                    let id = parse_id(&value)?;
                                    let mut ids: Vec<_> =
                                        library.catalogue.apps.iter().map(|a| a.id).collect();
                                    let i = ids
                                        .iter()
                                        .position(|a| *a == id)
                                        .ok_or_else(|| invalid("Application inconnue"))?;
                                    let j = if action == "up" {
                                        i.saturating_sub(1)
                                    } else {
                                        (i + 1).min(ids.len() - 1)
                                    };
                                    ids.swap(i, j);
                                    library.reorder(ids)?;
                                }
                                "delete" => {
                                    let id = parse_id(&value)?;
                                    library.mark_delete(id)?;
                                    let _ = worker_proxy.send_event(Event::DeleteStore(id));
                                }
                                "export" => {
                                    if let Some(p) = rfd::FileDialog::new()
                                        .set_file_name("webdesk-local.js")
                                        .save_file()
                                    {
                                        webdesk::files::atomic_write(
                                            &p,
                                            include_bytes!("../assets/webdesk-local.js"),
                                        )?;
                                    }
                                }
                                _ => return Err(invalid("Action inconnue")),
                            }
                            Ok(())
                        })();
                        let _ =
                            worker_proxy.send_event(Event::Catalogue(library.catalogue.clone()));
                        let _ = worker_proxy.send_event(Event::Done {
                            action,
                            id,
                            error: result.err().map(|e| e.to_string()),
                            reopen,
                        });
                    }
                }
            }
        })?;
    let window = WindowBuilder::new()
        .with_title("WebDesk")
        .with_inner_size(tao::dpi::LogicalSize::new(1180., 780.))
        .with_min_inner_size(tao::dpi::LogicalSize::new(700., 480.))
        .build(&event_loop)?;
    let menu = Menu::new();
    #[cfg(target_os = "macos")]
    let app_menu = Submenu::with_items(
        "WebDesk",
        true,
        &[
            &PredefinedMenuItem::hide(Some("Masquer WebDesk")),
            &PredefinedMenuItem::quit(Some("Quitter WebDesk")),
        ],
    )?;
    #[cfg(target_os = "linux")]
    let quit = MenuItem::new(
        "Quitter WebDesk",
        true,
        Some(Accelerator::new(Modifiers::CONTROL, Code::KeyQ)),
    );
    #[cfg(target_os = "linux")]
    let app_menu = Submenu::with_items("WebDesk", true, &[&quit])?;
    let edit = Submenu::with_items(
        "Édition",
        true,
        &[
            &PredefinedMenuItem::undo(Some("Annuler")),
            &PredefinedMenuItem::redo(Some("Rétablir")),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::cut(Some("Couper")),
            &PredefinedMenuItem::copy(Some("Copier")),
            &PredefinedMenuItem::paste(Some("Coller")),
            &PredefinedMenuItem::select_all(Some("Tout sélectionner")),
        ],
    )?;
    let reveal = MenuItem::new(
        "Afficher la bibliothèque",
        true,
        Some(Accelerator::new(
            if cfg!(target_os = "macos") {
                Modifiers::META
            } else {
                Modifiers::CONTROL
            },
            Code::KeyB,
        )),
    );
    let view_menu = Submenu::with_items(
        "Présentation",
        true,
        &[
            &reveal,
            &PredefinedMenuItem::fullscreen(Some("Plein écran")),
        ],
    )?;
    menu.append_items(&[&app_menu, &edit, &view_menu])?;
    #[cfg(target_os = "macos")]
    menu.init_for_nsapp();
    #[cfg(target_os = "linux")]
    {
        use tao::platform::unix::WindowExtUnix;
        menu.init_for_gtk_window(window.gtk_window(), window.default_vbox())?;
    }
    webviews::prepare_container(&window);
    let menu_proxy = proxy.clone();
    let reveal_id = reveal.id().clone();
    #[cfg(target_os = "linux")]
    let quit_id = quit.id().clone();
    MenuEvent::set_event_handler(Some(move |event: MenuEvent| {
        if event.id == reveal_id {
            let _ = menu_proxy.send_event(Event::Ui(json!({"action":"expand"})));
        }
        #[cfg(target_os = "linux")]
        if event.id == quit_id {
            let _ = menu_proxy.send_event(Event::Ui(json!({"action":"quit"})));
        }
    }));
    let ui_proxy = proxy.clone();
    let html = include_str!("../assets/ui.html")
        .replace("__GUIDE__", include_str!("../assets/guide.html"));
    let ui_builder = WebViewBuilder::new()
        .with_bounds(webviews::bounds(&window, 0.))
        .with_incognito(true)
        .with_navigation_handler(move |u| {
            u == "webdesk-ui://localhost/"
                || u == "webdesk-ui://localhost"
                || (smoke && u == "webdesk-ui://localhost/browser-smoke.html")
                || (smoke && u == "about:srcdoc")
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_custom_protocol("webdesk-ui".into(), move |_, request| {
            let (mime, body) = match request.uri().path() {
                "/browser-smoke.html" if smoke => (
                    "text/html; charset=utf-8",
                    include_str!("../assets/browser-smoke.html")
                        .replace(
                            "window.webkit.messageHandlers.ipc.postMessage",
                            "window.webkit?.messageHandlers?.ipc?.postMessage",
                        )
                        .into_bytes(),
                ),
                "/webdesk-local.js" if smoke => (
                    "text/javascript",
                    include_bytes!("../assets/webdesk-local.js").to_vec(),
                ),
                "/fixture.txt" if smoke => ("text/plain", b"fixture HTTP".to_vec()),
                _ => ("text/html; charset=utf-8", html.clone().into_bytes()),
            };
            let mut r = wry::http::Response::new(std::borrow::Cow::Owned(body));
            r.headers_mut()
                .insert("content-type", wry::http::HeaderValue::from_static(mime));
            r
        })
        .with_ipc_handler(move |r| {
            if bridge::authorized(&r.uri().to_string(), "webdesk-ui://localhost")
                && let Ok(v) = serde_json::from_str(r.body())
            {
                let _ = ui_proxy.send_event(Event::Ui(v));
            }
        })
        .with_url("webdesk-ui://localhost/");
    let ui = webviews::build_child(ui_builder, &window)?;
    let mut profiles = webviews::Profiles::default();
    let mut catalogue = initial;
    let mut opened: HashMap<Uuid, webviews::Instance> = HashMap::new();
    let mut retiring: HashMap<Uuid, webviews::Instance> = HashMap::new();
    let mut smoke_phase = 0u32;
    let mut smoke_inspector_checked = false;
    let mut smoke_first = None;
    let mut smoke_second = None;
    let mut browser_smoke_ok = false;
    let mut cross_frame_smoke_ok = false;
    let mut busy = HashSet::new();
    let mut deletion_attempts: HashMap<Uuid, u32> = HashMap::new();
    let mut active = None;
    let mut guide = false;
    let mut expanded = false;
    let mut inspecting = false;
    for id in &catalogue.pending_deletions {
        let _ = proxy.send_event(Event::DeleteStore(*id));
    }
    let render = |ui: &WebView,
                  c: &Catalogue,
                  opened: &HashMap<Uuid, webviews::Instance>,
                  active: Option<Uuid>,
                  guide: bool,
                  expanded: bool| {
        let s = json!({"apps":c.apps,"pinned":c.pinned,"opened":opened.keys().collect::<Vec<_>>(),"active":active,"guide":guide,"expanded":expanded,"inspecting":opened.values().any(|a|a.view.is_devtools_open())});
        let _ = ui.evaluate_script(&format!("window.render&&window.render({s})"));
    };
    let notify = |ui: &WebView, s: &str| {
        let _ = ui.evaluate_script(&format!("message({})", json!(s)));
    };
    #[cfg(target_os = "linux")]
    let mut shutdown_exit = None;
    #[cfg(target_os = "linux")]
    let mut shutdown_waiting = false;
    #[cfg(target_os = "linux")]
    let mut shutdown_complete = false;
    let mut handle_event = move |event: TaoEvent<'_, Event>,
                                 _: &tao::event_loop::EventLoopWindowTarget<Event>,
                                 control: &mut ControlFlow| {
        let _keep_smoke_directory = &smoke_dir;

        *control = ControlFlow::Wait;

        let mut layout = false;
        let mut focus_app = false;

        match event {
            TaoEvent::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                #[cfg(target_os = "macos")]
                {
                    for app in opened.values() {
                        app.session.close();
                    }
                    opened.clear();
                }
                *control = ControlFlow::Exit;
            }
            TaoEvent::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            }
            | TaoEvent::WindowEvent {
                event: WindowEvent::ScaleFactorChanged { .. },
                ..
            } => {
                let _ = ui.set_bounds(webviews::bounds(&window, 0.));
                layout = true;
            }
            #[cfg(target_os = "linux")]
            TaoEvent::UserEvent(Event::LinuxShutdownTimeout) => {
                if shutdown_exit.is_some() && !shutdown_complete {
                    eprintln!("WebKit shutdown: acquittement natif absent après 15 secondes");
                    shutdown_complete = true;
                    *control = ControlFlow::ExitWithCode(1);
                }
            }
            #[cfg(target_os = "linux")]
            TaoEvent::UserEvent(Event::LinuxShutdownReady(error)) => {
                shutdown_complete = true;
                if let Some(error) = error {
                    eprintln!("WebKit shutdown: {error}");
                    shutdown_exit = Some(1);
                }
                *control = ControlFlow::ExitWithCode(shutdown_exit.unwrap_or(0));
            }
            TaoEvent::UserEvent(Event::Retired(generation)) => {
                retiring.remove(&generation);
            }
            TaoEvent::UserEvent(Event::SmokeExit(ok)) => {
                println!("NATIVE_LIFECYCLE: {}", if ok { "PASS" } else { "FAIL" });
                *control = ControlFlow::ExitWithCode(if ok { 0 } else { 1 });
            }
            TaoEvent::UserEvent(Event::SmokeInspectorCheck) => {
                let native_ok = active.and_then(|id| opened.get(&id)).is_some_and(|a| {
                    a.view.is_devtools_open() && webviews::inspector_is_detached(&a.view)
                });
                let p = proxy.clone();
                let _ = ui.evaluate_script_with_callback(
                    include_str!("../assets/context-smoke.js"),
                    move |result| {
                        let _ =
                            p.send_event(Event::SmokeInspectorUi(native_ok && result == "true"));
                    },
                );
            }
            TaoEvent::UserEvent(Event::SmokeInspectorUi(ok)) => {
                println!("INSPECTOR_SIDEBAR: {}", if ok { "PASS" } else { "FAIL" });
                println!("CONTEXT_MENU: {}", if ok { "PASS" } else { "FAIL" });
                for a in opened.values() {
                    a.view.close_devtools();
                }
                let _ = proxy.send_event(Event::SmokeComplete(ok));
            }
            TaoEvent::UserEvent(Event::SmokeComplete(ok)) => {
                if ok && smoke_phase == 0 && !smoke_inspector_checked {
                    smoke_inspector_checked = true;
                    let _ = proxy.send_event(Event::Ui(json!({"action":"inspect","id":active})));
                    let p = proxy.clone();
                    thread::spawn(move || {
                        thread::sleep(std::time::Duration::from_millis(900));
                        let _ = p.send_event(Event::SmokeInspectorCheck);
                    });
                    return;
                }
                if !ok {
                    *control = ControlFlow::ExitWithCode(1);
                } else {
                    let id = active;

                    if let Some(id) = id {
                        close(&mut opened, &mut retiring, id);
                    }
                    active = None;

                    match smoke_phase {
                        0 => {
                            smoke_first = id;
                            smoke_phase = 1;
                            let _ = tx.try_send(Job::Ui {
                                value: json!({
                                "action":"__smoke_update","id":id}
                                ),
                                reopen: true,
                            });
                        }
                        1 => {
                            smoke_phase = 2;
                            let _ = proxy.send_event(Event::Ui(json!({
                            "action":"demo"}
                            )));
                        }
                        2 => {
                            smoke_second = id;
                            smoke_phase = 3;
                            let _ = proxy.send_event(Event::Ui(json!({
                            "action":"open","id":smoke_first}
                            )));
                        }
                        3 => {
                            smoke_phase = 4;
                            let _ = tx.try_send(Job::Ui {
                                value: json!({
                                "action":"delete","id":smoke_first}
                                ),
                                reopen: false,
                            });
                        }
                        _ => (),
                    }
                }
            }
            TaoEvent::UserEvent(Event::Reply {
                id,
                generation,
                reply,
            }) => {
                if let Some(a) = opened.get(&id)
                    && a.generation == generation
                    && let Ok(r) = serde_json::to_string(&reply)
                {
                    let _ = a.view.evaluate_script(&format!(
                        "window.__webdeskReply&&window.__webdeskReply({r})"
                    ));
                }
            }
            TaoEvent::UserEvent(Event::Catalogue(c)) => {
                catalogue = c;
                render(&ui, &catalogue, &opened, active, guide, expanded);
                layout = true;
            }
            TaoEvent::UserEvent(Event::DeleteStore(id)) => {
                let p = proxy.clone();
                #[cfg(target_os = "linux")]
                profiles.remove(&root, id, p);
                #[cfg(target_os = "macos")]
                if let Err(e) = WebView::fetch_data_store_identifiers(move |stores| {
                    let event = if stores.contains(id.as_bytes()) {
                        Event::RemoveStore(id)
                    } else {
                        Event::StoreRemoved(id, None)
                    };
                    let _ = p.send_event(event);
                }) {
                    let _ = proxy.send_event(Event::StoreRemoved(id, Some(e.to_string())));
                }
            }
            #[cfg(target_os = "macos")]
            TaoEvent::UserEvent(Event::RemoveStore(id)) => {
                let p = proxy.clone();
                WebView::remove_data_store(id.as_bytes(), move |r| {
                    let _ = p.send_event(Event::StoreRemoved(id, r.err().map(|e| e.to_string())));
                });
            }
            TaoEvent::UserEvent(Event::StoreRemoved(id, error)) => {
                if let Some(e) = error {
                    let attempt = deletion_attempts.entry(id).or_default();
                    *attempt += 1;
                    if *attempt <= 30 {
                        let p = proxy.clone();
                        thread::spawn(move || {
                            thread::sleep(std::time::Duration::from_millis(100));
                            let _ = p.send_event(Event::DeleteStore(id));
                        });
                    } else {
                        notify(
                            &ui,
                            &format!(
                                "Suppression du stockage navigateur à reprendre au redémarrage : {e}"
                            ),
                        );
                        if smoke {
                            println!("STORE_DELETE_FAILED: {e}");
                            *control = ControlFlow::ExitWithCode(1);
                        }
                    }
                } else {
                    deletion_attempts.remove(&id);
                    if tx.try_send(Job::FinishDelete(id)).is_err() {
                        notify(
                            &ui,
                            "Suppression en attente ; redémarrez WebDesk pour reprendre.",
                        );
                    }
                }
            }
            #[cfg(target_os = "linux")]
            TaoEvent::UserEvent(Event::LinuxStoreCleared(id, error)) => {
                let error = error.or_else(|| {
                    profiles
                        .finish_remove(&root, id)
                        .err()
                        .map(|e| e.to_string())
                });
                let _ = proxy.send_event(Event::StoreRemoved(id, error));
            }
            TaoEvent::UserEvent(Event::Done {
                action,
                id,
                error,
                reopen,
            }) => {
                if smoke && error.is_some() {
                    println!("NATIVE_LIFECYCLE_ERROR: {:?}", error);
                    *control = ControlFlow::ExitWithCode(1);
                }

                if smoke {
                    println!(
                        "ACTION_DONE {action}, pending={}, phase={smoke_phase}",
                        catalogue.pending_deletions.len()
                    );
                }

                if smoke && action == "delete" && catalogue.pending_deletions.is_empty() {
                    if smoke_phase == 4 {
                        smoke_phase = 5;
                        let _ = tx.try_send(Job::Ui {
                            value: json!({
                            "action":"delete","id":smoke_second}
                            ),
                            reopen: false,
                        });
                    } else if smoke_phase == 5 {
                        let disk_ok = catalogue.apps.is_empty()
                            && [smoke_first, smoke_second]
                                .into_iter()
                                .flatten()
                                .all(|id| !root.join("apps").join(id.to_string()).exists());

                        let p = proxy.clone();
                        let ids = [smoke_first, smoke_second];

                        #[cfg(target_os = "linux")]
                        {
                            let profiles_ok = ids
                                .into_iter()
                                .flatten()
                                .all(|id| !webviews::profile_path(&root, id).exists());
                            let _ = p.send_event(Event::SmokeExit(disk_ok && profiles_ok));
                        }
                        #[cfg(target_os = "macos")]
                        if let Err(e) = WebView::fetch_data_store_identifiers(move |stores| {
                            let profiles_ok = ids
                                .into_iter()
                                .flatten()
                                .all(|id| !stores.contains(id.as_bytes()));
                            let _ = p.send_event(Event::SmokeExit(disk_ok && profiles_ok));
                        }) {
                            notify(&ui, &e.to_string());
                            *control = ControlFlow::ExitWithCode(1);
                        }
                    }
                }

                if let Some(id) = id {
                    busy.remove(&id);
                }

                if let Some(e) = error {
                    notify(&ui, &e);
                }

                if (reopen || action == "import" || action == "demo")
                    && action != "delete"
                    && let Some(id) = id
                {
                    let _ = proxy.send_event(Event::Ui(json!({
                    "action":"open","id":id}
                    )));
                }
            }
            TaoEvent::UserEvent(Event::Ui(v)) => {
                let action = v["action"].as_str().unwrap_or("");

                let id = parse_id(&v).ok();

                match action {
                    "quit" => {
                        #[cfg(target_os = "macos")]
                        {
                            for app in opened.values() {
                                app.session.close();
                            }
                            opened.clear();
                        }
                        *control = ControlFlow::Exit;
                    }
                    "ready" => {
                        render(&ui, &catalogue, &opened, active, guide, expanded);
                        if smoke {
                            let _=ui.evaluate_script("window.addEventListener('message',e=>{if(e.data?.type==='webdesk-browser-smoke')window.ipc.postMessage(JSON.stringify({action:'__browser_complete',...e.data}));});const f=document.createElement('iframe');f.hidden=true;f.src='/browser-smoke.html';document.body.append(f);");
                            let _ = ui.evaluate_script(r#"window.addEventListener('message',e=>{if(e.data?.type==='webdesk-cross-frame-smoke')window.ipc.postMessage(JSON.stringify({action:'__cross_frame_complete'}));});const cross=document.createElement('iframe');cross.hidden=true;cross.sandbox='allow-scripts';cross.srcdoc=`<script>const probe=JSON.stringify({action:'__iframe_probe'});try{window.webkit?.messageHandlers?.ipc?.postMessage(probe);}catch{}try{window.ipc?.postMessage(probe);}catch{}document.dispatchEvent(new CustomEvent('__wry_main_ipc',{detail:probe}));parent.postMessage({type:'webdesk-cross-frame-smoke'},'*');<\/script>`;document.body.append(cross);"#);
                        }
                    }
                    "__iframe_probe" if smoke => {
                        println!("NATIVE_IFRAME: FAIL");
                        *control = ControlFlow::ExitWithCode(1);
                    }
                    "__browser_complete" if smoke => {
                        if v["ok"] == true {
                            println!("BROWSER_WK: PASS; NATIVE_IFRAME: PASS");
                            browser_smoke_ok = true;
                            if cross_frame_smoke_ok {
                                let _ = proxy.send_event(Event::Ui(json!({"action":"demo"})));
                            }
                        } else {
                            println!("BROWSER_WK: FAIL {v}");
                            *control = ControlFlow::ExitWithCode(1);
                        }
                    }
                    "__cross_frame_complete" if smoke => {
                        println!("NATIVE_CROSS_ORIGIN_IFRAME: PASS");
                        cross_frame_smoke_ok = true;
                        if browser_smoke_ok {
                            let _ = proxy.send_event(Event::Ui(json!({"action":"demo"})));
                        }
                    }

                    "open" => {
                        if let Some(id) = id {
                            if busy.contains(&id) {
                                notify(&ui, "Une opération est en cours sur cette application.");
                                return;
                            }

                            if let Some(a) = catalogue.apps.iter().find(|a| a.id == id) {
                                if let std::collections::hash_map::Entry::Vacant(e) =
                                    opened.entry(id)
                                {
                                    match webviews::open(
                                        &window,
                                        a,
                                        &root,
                                        &mut profiles,
                                        260.,
                                        tx.clone(),
                                        proxy.clone(),
                                        if smoke { Some(smoke_phase) } else { None },
                                    ) {
                                        Ok(view) => {
                                            e.insert(view);
                                        }
                                        Err(e) => {
                                            let _ = ui.evaluate_script(&format!(
                                                "window.showLoadError({}, {})",
                                                json!(format!("Chargement impossible : {e}")),
                                                json!(id)
                                            ));
                                        }
                                    }
                                }

                                if opened.contains_key(&id) {
                                    active = Some(id);
                                    focus_app = true;
                                    guide = false;
                                    expanded = false;
                                }
                            }
                        }
                        layout = true;
                        render(&ui, &catalogue, &opened, active, guide, expanded);
                    }
                    "close" => {
                        if let Some(id) = id {
                            close(&mut opened, &mut retiring, id);
                            if active == Some(id) {
                                active = catalogue
                                    .apps
                                    .iter()
                                    .find(|a| opened.contains_key(&a.id))
                                    .map(|a| a.id);
                            }
                        }
                        layout = true;
                        render(&ui, &catalogue, &opened, active, guide, expanded);
                    }
                    "reload" => {
                        if let Some(a) = id.and_then(|id| opened.get(&id))
                            && let Err(e) = a.view.reload()
                        {
                            notify(&ui, &e.to_string());
                        }
                    }
                    "inspect" => {
                        if let Some(a) = id.and_then(|id| opened.get(&id)) {
                            expanded = true;
                            layout = true;
                            render(&ui, &catalogue, &opened, active, guide, expanded);
                            a.view.open_devtools();
                            webviews::detach_inspector(&a.view);
                        }
                    }
                    "expand" => {
                        expanded = true;
                        layout = true;
                        render(&ui, &catalogue, &opened, active, guide, expanded);
                        let _ = ui.focus();
                        let _ = ui.evaluate_script("document.querySelector('#import').focus()");
                    }
                    "collapse" => {
                        expanded = inspecting;
                        layout = true;
                    }
                    "guide" => {
                        guide = true;
                        layout = true;
                    }
                    "back" => {
                        guide = false;
                        focus_app = true;
                        layout = true;
                        render(&ui, &catalogue, &opened, active, guide, expanded);
                    }
                    "delete" | "update" => {
                        if let Some(id) = id {
                            let confirmed=action!="delete" || rfd::MessageDialog::new().set_title("Supprimer l’application ?").set_description("Les sources, les fichiers privés, les documents et le stockage navigateur seront supprimés définitivement.").set_buttons(rfd::MessageButtons::YesNo).show()==rfd::MessageDialogResult::Yes;

                            if confirmed {
                                if !busy.insert(id) {
                                    notify(&ui, "Une opération est déjà en cours.");
                                    return;
                                }
                                let reopen = opened.contains_key(&id);
                                close(&mut opened, &mut retiring, id);
                                if active == Some(id) {
                                    active = None;
                                }

                                if tx.try_send(Job::Ui { value: v, reopen }).is_err() {
                                    busy.remove(&id);
                                    notify(&ui, "Trop d’opérations en attente");
                                }
                                layout = true;
                                render(&ui, &catalogue, &opened, active, guide, expanded);
                            }
                        }
                    }
                    _ => {
                        if tx
                            .try_send(Job::Ui {
                                value: v,
                                reopen: false,
                            })
                            .is_err()
                        {
                            notify(&ui, "Trop d’opérations en attente");
                        }
                    }
                }
            }
            _ => (),
        }

        let inspector_visible = opened.values().any(|a| a.view.is_devtools_open());
        if inspector_visible != inspecting {
            inspecting = inspector_visible;
            if !inspecting {
                expanded = false;
            }
            render(&ui, &catalogue, &opened, active, guide, expanded);
            layout = true;
        }
        if inspecting {
            for a in opened.values().filter(|a| a.view.is_devtools_open()) {
                webviews::detach_inspector(&a.view);
            }
            // WebKit opens and closes its inspector asynchronously, outside UI IPC.
            // Poll only while inspecting; never override an exit request.
            if matches!(*control, ControlFlow::Wait) {
                *control = ControlFlow::WaitUntil(
                    std::time::Instant::now() + std::time::Duration::from_millis(150),
                );
            }
        }
        #[cfg(target_os = "linux")]
        if !shutdown_complete {
            if let ControlFlow::ExitWithCode(code) = *control {
                if shutdown_exit.is_none() {
                    let timeout_proxy = proxy.clone();
                    thread::spawn(move || {
                        thread::sleep(std::time::Duration::from_secs(15));
                        let _ = timeout_proxy.send_event(Event::LinuxShutdownTimeout);
                    });
                }
                shutdown_exit.get_or_insert(code);
                for id in opened.keys().copied().collect::<Vec<_>>() {
                    close(&mut opened, &mut retiring, id);
                }
            }
            if shutdown_exit.is_some() {
                *control = ControlFlow::Wait;
                if retiring.is_empty() && !shutdown_waiting {
                    shutdown_waiting = true;
                    profiles.shutdown_barrier(proxy.clone());
                }
            }
        }
        if layout {
            let left = if catalogue.pinned || expanded || inspecting || active.is_none() || guide {
                260.
            } else {
                8.
            };
            for (id, a) in &opened {
                let visible = Some(*id) == active && !guide;
                let _ = a.view.set_visible(visible);
                let _ = a.view.set_bounds(webviews::bounds(&window, left));
                if visible && focus_app {
                    let _ = a.view.focus();
                }
            }
        }
    };
    #[cfg(target_os = "linux")]
    {
        use tao::platform::run_return::EventLoopExtRunReturn;
        let code = event_loop.run_return(|event, target, control| {
            webviews::autoreleasepool(|| handle_event(event, target, control))
        });
        // Tao::run exits the process without dropping its captured WebViews.
        // run_return lets the real application release profiles and GTK objects.
        drop(handle_event);
        if code != 0 {
            return Err(format!("Arrêt de WebDesk avec le code {code}").into());
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    event_loop.run(move |event, target, control| {
        webviews::autoreleasepool(|| handle_event(event, target, control))
    });
}

fn close(
    opened: &mut HashMap<Uuid, webviews::Instance>,
    retiring: &mut HashMap<Uuid, webviews::Instance>,
    id: Uuid,
) {
    if let Some(a) = opened.remove(&id) {
        a.session.close();
        if a.view.is_devtools_open() {
            a.view.close_devtools();
        }
        let _ = a.view.set_visible(false);
        if a.view.load_url("about:blank").is_ok() {
            retiring.insert(a.generation, a);
        }
    }
}
fn main() {
    if let Err(e) = run() {
        eprintln!("WebDesk : {e}");
        if std::env::args().any(|arg| arg.starts_with("--smoke-")) {
            std::process::exit(1);
        }
        rfd::MessageDialog::new()
            .set_title("WebDesk — Erreur")
            .set_description(e.to_string())
            .show();
        std::process::exit(1);
    }
}
