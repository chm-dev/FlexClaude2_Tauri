mod commands;
mod config;
mod history;
mod job;
mod log;
mod pty;
mod settings;
mod shells;
mod state;
mod window;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{
    Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindowBuilder,
    WindowEvent, image::Image, menu::{Menu, MenuItem}, tray::{
        MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
    },
    window::Color,
};

use crate::state::AppState;

pub const WINDOW_LABEL: &str = "main";

/// Modal alert for a fatal startup problem (user decision 2026-12-13): the
/// global shortcut could not be registered, so the instance is closed before
/// the window is ever rendered. Blocks until the user dismisses the dialog;
/// the log path is shown so the detail is findable afterwards. Windows-only:
/// on Linux a registration failure is non-fatal (issue #25 — the window is
/// force-shown instead, see `setup` below).
#[cfg(windows)]
fn show_startup_error(detail: &str, shortcut: &str, log_path: &std::path::Path) {
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, MB_ICONERROR, MB_OK, MB_SETFOREGROUND, MB_TOPMOST,
    };
    use windows::core::PCWSTR;

    let log = log_path.display().to_string();
    let text = format!(
        "FlexClaude Terminal could not start.\r\n\r\n\
         {detail}\r\n\r\n\
         Another application is probably already using {shortcut}.\r\n\r\n\
         Close the conflicting application and start FlexClaude Terminal again.\r\n\r\n\
         Details were written to:\r\n{log}"
    );
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let caption: Vec<u16> = "FlexClaude Terminal"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        MessageBoxW(
            None,
            PCWSTR(wide.as_ptr()),
            PCWSTR(caption.as_ptr()),
            MB_OK | MB_ICONERROR | MB_SETFOREGROUND | MB_TOPMOST,
        );
    }
}

/// Show/hide the main window through the quake toggle, so the tray behaves
/// exactly like the global shortcut (slide animation, debounce, bounds
/// persistence — `window::quake::toggle`).
fn toggle_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
        return;
    };
    let state = app.state::<AppState>();
    window::quake::toggle(
        &window,
        state.focused.load(Ordering::SeqCst),
        &state.config,
        &state.quake,
    );
}

/// Restart retention (F24): snapshot the live terminals' cwds into the config
/// (`terminalCwds`) so a restored tab reopens where the user left it. Runs
/// before the PTYs are torn down — the PEB read and the OSC 7 tracker both
/// need the shell process alive. Guarded so the multiple exit events a
/// shutdown emits (`WindowEvent::Destroyed` → `ExitRequested` → `Exit`)
/// capture exactly once; a later event would otherwise see the already-closed
/// PTYs and overwrite the map with an empty one.
fn capture_terminal_cwds(state: &AppState) {
    if state.cwds_captured.swap(true, Ordering::SeqCst) {
        return;
    }
    let cwds: Vec<(String, String)> = state
        .terminals
        .live_cwds()
        .into_iter()
        .filter_map(|(id, cwd)| cwd.map(|c| (id, c)))
        .collect();
    state.config.set_terminal_cwds(cwds);
}

/// Unix app-exit sweep (issue #26): SIGKILL every registered shell session
/// (cooperative `/proc` scan, `job.rs`) after the PTYs are closed. Windows
/// needs nothing here — the Job Object with `KILL_ON_JOB_CLOSE` tears the
/// shells and their descendants down when the process ends. Idempotent, so
/// the several exit events a shutdown emits are safe.
#[cfg(not(windows))]
fn sweep_sessions(state: &AppState) {
    if let Some(job) = state.job.as_ref() {
        job.kill_all();
    }
}

/// Windows: nothing to sweep by hand (see the Unix overload above).
#[cfg(windows)]
fn sweep_sessions(_state: &AppState) {}

/// System tray (roadmap F6): the settings gear lives in the TopBar, which is
/// hidden by default, so the tray is the always-reachable entry point. Left
/// click toggles the window like the quake shortcut; the menu (right click)
/// offers Show/Hide, Settings (renderer event `open-settings`, the same modal
/// `Ctrl+,` opens) and Quit (the `window_control("close")` path, so the run
/// loop tears the PTYs down and flushes the config).
fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "tray-toggle", "Show / Hide Window", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "tray-settings", "Settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "tray-quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle, &settings, &quit])?;

    TrayIconBuilder::new()
        .icon(Image::from_bytes(include_bytes!("../icons/32x32.png"))?)
        .tooltip("FlexClaude Terminal")
        .menu(&menu)
        // libappindicator semantics: menu on right click only, so a left
        // click can toggle the window. Under the Linux `linux-ksni`
        // backend (see Cargo.toml) this flag does not decide the click:
        // the desktop's StatusNotifier host decides whether a left click
        // activates (Activate -> `TrayIconEvent::Click`, toggled by the
        // handler below) or opens the menu. The "Show / Hide Window"
        // menu item therefore stays as the guaranteed toggle path.
        .show_menu_on_left_click(false)
        .on_menu_event(|handle, event| {
            match event.id().as_ref() {
                "tray-toggle" => toggle_main_window(handle),
                "tray-settings" => {
                    if let Err(e) = handle.emit("open-settings", ()) {
                        eprintln!("WARN: tray settings emit failed: {e}");
                    }
                }
                "tray-quit" => match handle.get_webview_window(WINDOW_LABEL) {
                    Some(window) => {
                        let _ = window.close();
                    }
                    None => handle.exit(0),
                },
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            // Windows fires Click on both press and release; act on the
            // release only, once per click.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

/// Linux (issue #28): the app is X11-only for now — the tray and
/// global-shortcut paths assume Xorg — so a Wayland session is refused
/// before the Tauri builder starts anything. Pure decision, injected so
/// tests need no env mutation: unset/empty/non-Wayland values pass through.
#[cfg(target_os = "linux")]
fn wayland_session(session_type: Option<&str>) -> bool {
    session_type.is_some_and(|value| value.trim().eq_ignore_ascii_case("wayland"))
}

/// Linux (issue #28): refuse to start in a Wayland session. The stderr
/// message is the primary notice (menu launches may have no console, hence
/// the best-effort `app.log` copy too); exit 1, like the other fatal
/// startup paths. X11 / unset / empty `XDG_SESSION_TYPE` returns at once.
#[cfg(target_os = "linux")]
fn refuse_wayland_session() {
    if !wayland_session(std::env::var("XDG_SESSION_TYPE").ok().as_deref()) {
        return;
    }
    eprintln!(
        "FlexClaude Terminal (FlexTerm) does not support Wayland sessions yet.\n\
         Please log into / run an X11 (Xorg) session and start FlexClaude Terminal again."
    );
    if let Some(config_dir) = pre_tauri_config_dir() {
        let _ = std::fs::create_dir_all(&config_dir);
        log::line(
            &config_dir,
            "FATAL: refusing to start in a Wayland session; X11 (Xorg) is required",
        );
    }
    std::process::exit(1);
}

/// App config dir before Tauri exists: `$XDG_CONFIG_HOME` when non-empty and
/// absolute, else `$HOME/.config`, plus the `tauri.conf.json` identifier.
/// Only used by the Wayland refusal's log copy; `log::line` is best-effort,
/// so `None` just drops that copy.
#[cfg(target_os = "linux")]
fn pre_tauri_config_dir() -> Option<std::path::PathBuf> {
    fn usable(value: Option<std::ffi::OsString>) -> Option<std::path::PathBuf> {
        let path = std::path::PathBuf::from(value.filter(|v| !v.is_empty())?);
        if path.is_absolute() {
            Some(path)
        } else {
            None
        }
    }
    let base = match usable(std::env::var_os("XDG_CONFIG_HOME")) {
        Some(xdg) => xdg,
        None => usable(std::env::var_os("HOME"))?.join(".config"),
    };
    Some(base.join("com.example.flexclaude-terminal"))
}

pub fn run() {
    // Linux (issue #28): refuse Wayland sessions before the builder (and
    // with it every plugin, window, shortcut and tray) starts anything.
    #[cfg(target_os = "linux")]
    {
        refuse_wayland_session();
    }

    let builder = tauri::Builder::default()
        // Single instance (roadmap F7, closes D17). Registered first on
        // purpose: plugins init in add-order, so a second launch is detected
        // during plugin init — before `setup` runs — and exits after handing
        // its args to this instance. It therefore never reaches the quake
        // shortcut registration that would otherwise fail fatally (D22 stays
        // the first instance's behaviour) nor duplicate a windowless window.
        // The callback restores the existing window: it is skip-taskbar and
        // may be hidden (quake toggle / `--hidden` start) or minimized
        // (Win+Down), so unminimize + show + focus — the same show path the
        // quake fallback uses. Mid-startup (window not built yet) there is
        // nothing to focus; the second instance still exits, which is fine.
        //
        // `--toggle` (issue #25): a second launch carrying exactly `--toggle`
        // asks for the quake toggle itself — the same path Alt+` and the tray
        // use (slide animation, debounce, bounds persistence) — instead of the
        // plain restore above. On Linux `args` includes argv[0]; the exact
        // match is unaffected by that.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir());
            let toggle = args.iter().any(|a| a == "--toggle");
            log::line(
                &config_dir,
                &format!(
                    "single-instance: second launch (args={args:?}, cwd={cwd}) -> {}",
                    if toggle { "toggling main window" } else { "focusing main window" }
                ),
            );

            let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
                return;
            };
            if toggle {
                toggle_main_window(app);
            } else {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                // Linux (task-3): `set_focus` is denied by Muffin's
                // focus-stealing prevention; the EWMH activation is what
                // really focuses the restored window. Safe from this thread:
                // `window::activate` blocks on the main loop for the GTK
                // handle, like the window calls above it.
                window::activate::activate(&window);
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // F9: native open dialog for file-backed editor tabs.
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir());

            // `--hidden` start (parity with `main.js:173-176`): build the
            // window without ever showing it; Alt+` reveals it later. The
            // flag only takes effect when the shortcut registered cleanly —
            // a hidden window whose shortcut is dead would be unreachable.
            let argv: Vec<String> = std::env::args().skip(1).collect();
            let hidden = argv.iter().any(|a| a == "--hidden");
            // `--webgl` / `FLEXTERM_WEBGL=1`: force the WebGL terminal
            // renderer in dev builds. By default dev uses the DOM renderer
            // so tauri-pilot screenshots/accessibility can see terminal
            // content (the WebGL canvas is not captured); shipped builds
            // always use WebGL. Forwarded to the renderer as
            // `window.__FLEXTERM_WEBGL__` via an initialization script on
            // the window below, which runs before any app script.
            let webgl_flag = argv.iter().any(|a| a == "--webgl")
                || std::env::var("FLEXTERM_WEBGL")
                    .map(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
                    .unwrap_or(false);
            log::line(
                &config_dir,
                &format!("startup: hidden={hidden}, webgl={webgl_flag}, args={argv:?}"),
            );

            // Process reaper (decision D22, 2026-12-13; Unix reaper issue #26).
            // Windows: shells are assigned to a Job Object in
            // `pty::session::spawn`, and job membership is inherited, so the OS
            // kills a shell's detached grandchildren when the app process ends
            // — including a hard `taskkill /F`. Unix: the cooperative
            // SessionReaper records each shell's session id + `/proc`
            // starttime and sweeps them with SIGKILL on the exit paths below
            // (cooperative limits in `job.rs`). Creation failure is non-fatal:
            // log and carry on (back to the pre-job behaviour).
            let job = match job::Job::create() {
                Ok(j) => {
                    #[cfg(windows)]
                    log::line(&config_dir, "job: created (KILL_ON_JOB_CLOSE)");
                    #[cfg(not(windows))]
                    log::line(&config_dir, "job: Unix session reaper ready (cooperative /proc SIGKILL)");
                    Some(j)
                }
                Err(e) => {
                    log::line(
                        &config_dir,
                        &format!("job: FAILED to create: {e}; detached grandchildren may outlive the app"),
                    );
                    None
                }
            };

            // Config first: the quake shortcut is user-configurable now
            // (D23), so the stored `settings.quakeShortcut` decides what gets
            // registered below.
            let config = config::Config::load(&config_dir);
            let settings = config.get_settings();
            let quake_shortcut = settings.quake_shortcut.clone();
            log::line(
                &config_dir,
                &format!("config: loaded from {}", config_dir.display()),
            );

            app.manage(AppState {
                terminals: pty::Manager::new(),
                config,
                focused: AtomicBool::new(false),
                job,
                log_dir: config_dir.clone(),
                quake: Arc::new(window::quake::QuakeCtl::new()),
                registered_shortcut: Mutex::new(quake_shortcut.clone()),
                cwds_captured: AtomicBool::new(false),
            });

            // The shortcut is registered BEFORE the window is built. With
            // `skip_taskbar` + the top bar hidden by default, a dead shortcut
            // makes the app unreachable. Windows keeps the fatal response
            // (user decision 2026-12-13, overrides plan D14/R4): alert and
            // exit before anything is rendered. Linux (issue #25) must never
            // leave an unreachable hidden window either, but there is no
            // modal-alert path there — so instead of exiting we log the
            // failure and force the window visible below, overriding `--hidden`.
            // Nothing has been spawned at this point either way.
            // `mut` is only used on the non-Windows arm below; Windows exits
            // inside the error branch, so allow the otherwise-unused `mut`.
            #[allow(unused_mut)]
            let mut force_visible = false;
            if let Err(e) = window::quake::register(app.handle(), &quake_shortcut) {
                let detail = format!("could not register {quake_shortcut}: {e}");
                #[cfg(windows)]
                {
                    log::line(&config_dir, &format!("FATAL: {detail}"));
                    show_startup_error(&detail, &quake_shortcut, &config_dir.join("app.log"));
                    // Persist a possible first-run migration before the abrupt
                    // end; no PTYs exist yet, so there is nothing else to tear
                    // down. Exit code 1: startup failed, the user must act.
                    app.state::<AppState>().config.flush();
                    std::process::exit(1);
                }
                #[cfg(not(windows))]
                {
                    log::line(
                        &config_dir,
                        &format!("WARN: {detail}; forcing the window visible so the app stays reachable"),
                    );
                    force_visible = true;
                }
            }

            // The window is built here rather than declared in
            // `tauri.conf.json`: config windows are created *after* the setup
            // hook runs (tauri `app.rs`, `app.ran_setup`), so bounds could not
            // be applied before the first paint there.
            let mut window_builder = WebviewWindowBuilder::new(
                app.handle(),
                WINDOW_LABEL,
                WebviewUrl::App("index.html".into()),
            )
            .title("FlexClaude Terminal")
            .decorations(false)
            .transparent(false)
            .shadow(false)
            .skip_taskbar(true)
            // The window must not be movable or resizable by system means.
            // `resizable(false)` drops WS_SIZEBOX/WS_THICKFRAME, which removes
            // the drag-to-resize borders *and* makes Windows refuse to Aero-Snap
            // the window (Win+Arrow tiling and drag-to-edge both stop working —
            // they key off WS_THICKFRAME). Programmatic control is unaffected:
            // `set_size`/`set_position`/`maximize` still work, so the bounds
            // restore, the top-bar maximize button, and any future in-app
            // resize/move feature keep functioning. The renderer no longer
            // carries a `data-tauri-drag-region` either, so nothing can initiate
            // a system drag.
            .resizable(false)
            .visible(false)
            .focused(true)
            // The native drag-drop handler is left ENABLED (the default): it
            // supplies real file paths for OS file drops via `tauri://drag-drop`
            // (WebView2's HTML5 DnD gives none — empty `text/uri-list`, no
            // `File.path`). The top-bar drag is mouse-based (phase 1), so the
            // HTML5 DnD this replaces no longer matters; only Monaco's
            // drop-into-editor (HTML5) is lost, which is acceptable.
            .background_color(Color(0x1a, 0x18, 0x1a, 0xff));
            if webgl_flag {
                window_builder =
                    window_builder.initialization_script("window.__FLEXTERM_WEBGL__ = true;");
            }
            let window = window_builder.build()?;

            // Win+Up must not maximize this window (parity with the Electron
            // app, which blocks Win+Up but still allows Win+Down minimize).
            // Installed as soon as the window exists; the subclass swallows
            // WM_SYSCOMMAND/SC_MAXIMIZE before tao forwards it to DefWindowProc.
            // The top-bar maximize button is unaffected — it goes through
            // ShowWindow, not WM_SYSCOMMAND. See window::no_maximize.
            #[cfg(windows)]
            match window.hwnd() {
                Ok(hwnd) => {
                    if !window::no_maximize::block_shell_maximize(hwnd) {
                        eprintln!("WARN: maximize-block subclass was refused by comctl32");
                    }
                }
                Err(e) => eprintln!("WARN: no window hwnd for the maximize block: {e}"),
            }

            // Size before position, so the window does not visibly reflow.
            let bounds = window::bounds::resolve_saved(&window, &app.state::<AppState>().config);
            let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
            let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));

            // `hidden` only survives when the shortcut registered cleanly: a
            // hidden skip-taskbar window with a dead shortcut is unreachable
            // (the reason the Windows path is fatal at all), so a failed
            // registration force-shows even an explicit `--hidden` start.
            if !hidden || force_visible {
                let _ = window.show();
                let _ = window.set_focus();
                // Linux (task-3): also send the EWMH activation, because
                // Muffin denies the present-with-time `set_focus` resolves to.
                // `setup` runs on the main thread, where the helper's XID
                // retry would sleep before the pending `show()` has been
                // processed and the window realized, so run it on a
                // short-lived thread.
                #[cfg(target_os = "linux")]
                {
                    let win = window.clone();
                    std::thread::spawn(move || window::activate::activate(&win));
                }
            }

            // Tray creation is non-fatal (the job-object pattern above): log
            // and carry on. The quake shortcut still guarantees reachability.
            match build_tray(app) {
                Ok(()) => log::line(
                    &config_dir,
                    if cfg!(target_os = "linux") {
                        "tray: created (linux-ksni)"
                    } else {
                        "tray: created"
                    },
                ),
                Err(e) => log::line(&config_dir, &format!("tray: FAILED to create: {e}")),
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::terminal::create_terminal,
            commands::terminal::write_terminal,
            commands::terminal::resize_terminal,
            commands::terminal::close_terminal,
            commands::terminal::get_terminal_cwd,
            commands::history::save_terminal_history,
            commands::history::load_terminal_history,
            commands::history::delete_terminal_history,
            commands::clipboard::read_clipboard_text,
            commands::clipboard::write_clipboard_text,
            commands::files::read_text_file,
            commands::files::write_text_file,
            commands::files::reveal_file_in_explorer,
            commands::files::open_path_in_explorer,
            commands::files::get_file_mtime,
            commands::shells::get_available_shells,
            commands::shells::get_custom_shells,
            commands::shells::save_shells,
            commands::layout::save_layout,
            commands::layout::load_layout,
            commands::presets::list_presets,
            commands::presets::save_preset,
            commands::presets::delete_preset,
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::settings::set_quake_shortcut,
            commands::settings::adjust_quake_height,
            commands::window::window_control,
        ]);

    // Debug-only automation bridge (tauri-pilot): a named-pipe JSON-RPC server
    // that lets the `tauri-pilot` CLI / MCP server inspect and drive the UI
    // (snapshot, click, eval, ipc, logs, ...). Not registered in release, where
    // the plugin's init() is a no-op anyway.
    #[cfg(debug_assertions)]
    let builder = builder.plugin(tauri_plugin_pilot::init());

    builder
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            let Some(state) = app.try_state::<AppState>() else {
                return;
            };

            match event {
                RunEvent::WindowEvent { label, event, .. } if label == WINDOW_LABEL => {
                    match event {
                        WindowEvent::Focused(focused) => {
                            state.focused.store(focused, Ordering::SeqCst);
                        }
                        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                            // Mid-slide geometry must not reach config.json
                            // (D24): the quake animation moves the window
                            // ~9 times in 150 ms, and the final position is
                            // saved by the animation thread itself.
                            if !state.quake.animating.load(Ordering::SeqCst) {
                                if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                                    window::bounds::save(&window, &state.config);
                                }
                            }
                        }
                        WindowEvent::Destroyed => {
                            // Tauri does not exit the process when the last
                            // window goes away on Windows; `window_control("close")`
                            // relies on this. The PTYs are torn down on exit.
                            if app.webview_windows().is_empty() {
                                // F24: capture the cwds before the shells die —
                                // the PEB read / OSC 7 tracker need the process
                                // alive.
                                capture_terminal_cwds(&state);
                                state.terminals.close_all();
                                // #26: SIGKILL any registered session
                                // survivors (Unix only; no-op on Windows).
                                sweep_sessions(&state);
                                state.config.flush();
                                app.exit(0);
                            }
                        }
                        _ => {}
                    }
                }
                RunEvent::ExitRequested { .. } => {
                    // Parity with `main.js:199-209`: kill the shells, then let
                    // the process go. The PTY threads are not joined — the
                    // process exiting is what closes their handles.
                    // F24: capture the cwds first (no-op when `Destroyed`
                    // already did — the guard makes the later events safe).
                    capture_terminal_cwds(&state);
                    state.terminals.close_all();
                    // #26: after the PTYs are closed, SIGKILL registered
                    // session survivors (Unix only; no-op on Windows).
                    sweep_sessions(&state);
                    state.config.flush();
                }
                RunEvent::Exit => {
                    // F24: last-chance capture for an exit path that reached
                    // here without `Destroyed`/`ExitRequested` (the guard makes
                    // it a no-op otherwise).
                    capture_terminal_cwds(&state);
                    // Symmetry with the other exit paths: close any PTYs left
                    // open when this arm is reached directly (idempotent —
                    // already-closed terminals are no-ops, Windows included).
                    state.terminals.close_all();
                    // #26: last-chance sweep for an exit path that skipped
                    // `ExitRequested` (Unix only; idempotent when already
                    // swept, no-op on Windows).
                    sweep_sessions(&state);
                    state.config.flush();
                }
                _ => {}
            }
        });
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn wayland_session_detects_wayland_case_insensitively() {
        assert!(wayland_session(Some("wayland")));
        assert!(wayland_session(Some("Wayland")));
        assert!(wayland_session(Some("WAYLAND")));
        assert!(wayland_session(Some("  wayland  ")));
    }

    #[test]
    fn wayland_session_passes_other_sessions() {
        assert!(!wayland_session(Some("x11")));
        assert!(!wayland_session(Some("tty")));
        assert!(!wayland_session(Some("")));
        assert!(!wayland_session(None));
    }
}
