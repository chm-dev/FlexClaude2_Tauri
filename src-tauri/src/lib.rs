mod commands;
mod config;
mod pty;
mod shells;
mod state;
mod window;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{
    Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    window::Color,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::state::AppState;

const WINDOW_LABEL: &str = "main";

/// The quake toggle. `global-hotkey`'s accelerator parser maps a literal
/// backtick to `Key::Backquote`, so this is the same combination the Electron
/// app registers (`globalShortcuts.js:17`). Alt+Shift+` is deliberately absent
/// — see `window/quake.rs`.
const SHORTCUT_TOGGLE: &str = "alt+`";

pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir());

            app.manage(AppState {
                terminals: pty::Manager::new(),
                config: config::Config::load(&config_dir),
                focused: AtomicBool::new(false),
            });

            // The window is built here rather than declared in
            // `tauri.conf.json`: config windows are created *after* the setup
            // hook runs (tauri `app.rs`, `app.ran_setup`), so bounds could not
            // be applied before the first paint there.
            let window = WebviewWindowBuilder::new(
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
            // Without this, HTML5 drag-and-drop — the whole layout UX — dies
            // silently (plan R3, AGENTS.md).
            .disable_drag_drop_handler()
            .background_color(Color(0x1a, 0x18, 0x1a, 0xff))
            .build()?;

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

            let _ = window.show();
            let _ = window.set_focus();

            let handle = app.handle().clone();
            if let Err(e) = app.global_shortcut().on_shortcut(
                SHORTCUT_TOGGLE,
                move |_app, _shortcut, event| {
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    let Some(window) = handle.get_webview_window(WINDOW_LABEL) else {
                        return;
                    };
                    let state = handle.state::<AppState>();
                    window::quake::toggle(
                        &window,
                        state.focused.load(Ordering::SeqCst),
                        &state.config,
                    );
                },
            ) {
                // R4: the window has no taskbar entry and the top bar is hidden
                // by default, so a dead shortcut would make the app
                // unreachable. It is already on screen, so log and carry on.
                eprintln!("FATAL: could not register {SHORTCUT_TOGGLE}: {e}");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::terminal::create_terminal,
            commands::terminal::write_terminal,
            commands::terminal::resize_terminal,
            commands::terminal::close_terminal,
            commands::shells::get_available_shells,
            commands::layout::save_layout,
            commands::layout::load_layout,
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
                            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                                window::bounds::save(&window, &state.config);
                            }
                        }
                        WindowEvent::Destroyed => {
                            // Tauri does not exit the process when the last
                            // window goes away on Windows; `window_control("close")`
                            // relies on this. The PTYs are torn down on exit.
                            if app.webview_windows().is_empty() {
                                state.terminals.close_all();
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
                    state.terminals.close_all();
                    state.config.flush();
                }
                RunEvent::Exit => {
                    state.config.flush();
                }
                _ => {}
            }
        });
}