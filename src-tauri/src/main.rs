// Unconditional (not the Tauri template's `cfg_attr(not(debug_assertions), …)`)
// so that `cargo tauri dev` also runs without a console window — that is M1
// pass criterion 1. The trade-off: Rust-side `eprintln!` goes nowhere unless a
// console is attached. See HANDOFF.md.
#![windows_subsystem = "windows"]

fn main() {
    flexclaude_terminal::run();
}