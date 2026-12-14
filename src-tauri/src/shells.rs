//! Port of the Electron app's `src/shellConfig.js` (Windows branch only).
//!
//! The list is an **ordered** array, not a map: the renderer maps it in order
//! and the fallback shell is "whatever is available" (`AGENTS.md` IPC
//! contract, plan §1.5). The Electron source gets that order for free from JS
//! object key insertion order (`shellConfig.js:289-293`); here it is explicit.

use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;

/// `CREATE_NO_WINDOW` — `where` must never flash a console.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, serde::Serialize)]
pub struct ShellDef {
    pub id: String,
    pub name: String,
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: String,
    pub env: BTreeMap<String, String>,
    pub icon: String,
}

impl ShellDef {
    fn new(id: &str, name: &str, executable: &str, args: &[&str], icon: &str) -> Self {
        Self {
            id: id.to_owned(),
            name: name.to_owned(),
            executable: executable.to_owned(),
            args: args.iter().map(|s| (*s).to_owned()).collect(),
            cwd: "${HOMEPATH}".to_owned(),
            env: BTreeMap::new(),
            icon: icon.to_owned(),
        }
    }
}

/// The four Windows shells in the order the Electron app lists them
/// (`shellConfig.js:9-46`).
fn defaults() -> Vec<ShellDef> {
    vec![
        ShellDef::new("cmd", "Command Prompt", "cmd.exe", &["/k"], "cmd"),
        ShellDef::new("powershell", "PowerShell 7", "pwsh.exe", &["-NoExit"], "powershell"),
        ShellDef::new("wps", "Windows PowerShell", "powershell.exe", &["-NoExit"], "powershell"),
        ShellDef::new("wsl", "WSL", "wsl.exe", &[], "wsl"),
    ]
}

/// Expands `${VAR}` placeholders (`shellConfig.js:167-176`). `HOMEPATH` maps to
/// the real home directory, matching `os.homedir()`; the `HOMEPATH` *env var*
/// on Windows is only the relative part (`\Users\name`), so it is not used.
/// An unresolvable placeholder is left verbatim, as in the source.
pub fn resolve_env_variables(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;

    while let Some(start) = rest.find("${") {
        out.push_str(&rest[..start]);
        match rest[start + 2..].find('}') {
            Some(end) => {
                let var = &rest[start + 2..start + 2 + end];
                let value = if var == "HOMEPATH" {
                    home_dir()
                } else {
                    std::env::var(var).ok()
                };
                match value {
                    Some(v) => out.push_str(&v),
                    None => out.push_str(&rest[start..start + 2 + end + 1]),
                }
                rest = &rest[start + 2 + end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }

    out.push_str(rest);
    out
}

fn home_dir() -> Option<String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|p| p.to_string_lossy().into_owned())
}

/// `shellConfig.js:144-160`: absolute paths are checked on disk, bare names
/// through `where`.
fn shell_exists(executable: &str) -> bool {
    let path = Path::new(executable);
    if path.is_absolute() {
        return path.exists();
    }

    let mut cmd = Command::new("where");
    cmd.arg(executable)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    matches!(cmd.status(), Ok(status) if status.success())
}

/// F1: cwd-tracking hook for the PowerShell-family shells. Neither `pwsh`
/// (PowerShell 7) nor `wps` (Windows PowerShell) emits OSC 7 natively under
/// ConPTY, so the spawn args gain a `-Command` preamble that wraps the
/// `prompt` function: every prompt render writes an OSC 7 file URI for the
/// current directory, which the PTY reader parses (`pty/session.rs`). The
/// wrapper *chains* to the user's prompt (profile or built-in default) — it
/// never replaces it — and is installed after the profile loads, so it wins
/// over profile prompts without clobbering them.
///
/// cmd.exe has no comparable hook mechanism and `wsl.exe` hands off to the
/// distro's login shell; those terminals keep cwd unknown, and splits off
/// them fall back to home (the pre-F1 behaviour).
const CWD_HOOK: &str = concat!(
    "$__fc_orig = $function:prompt; ",
    "$function:global:prompt = { ",
    "try { ",
    "$e = [char]27; $b = [char]7; ",
    "[Console]::Write(\"$e]7;file:///\" + ((Get-Location).Path -replace '\\\\','/') + $b) ",
    "} catch {}; ",
    "if ($__fc_orig) { & $__fc_orig } else { \"PS $(Get-Location)> \" } ",
    "} ",
);

/// Returns `shell` with the OSC 7 prompt hook added (pwsh/wps only).
pub fn with_cwd_hook(shell: &ShellDef) -> ShellDef {
    if shell.id != "powershell" && shell.id != "wps" {
        return shell.clone();
    }
    let mut out = shell.clone();
    out.args.push("-Command".to_owned());
    out.args.push(CWD_HOOK.to_owned());
    out
}

/// Available shells, in order. Computed once per process: the Electron app
/// re-runs `where` for all four shells on every spawn, which is pure waste and
/// does not change anything observable within a session.
pub fn available() -> &'static [ShellDef] {
    static CACHE: OnceLock<Vec<ShellDef>> = OnceLock::new();
    CACHE.get_or_init(|| {
        defaults()
            .into_iter()
            .filter(|shell| shell_exists(&shell.executable))
            .collect()
    })
}

/// `getShellConfig` (`shellConfig.js:271-282`): the requested id if available,
/// otherwise the default id (`cmd` on Windows), otherwise the first available.
pub fn get(shell_id: Option<&str>) -> Option<ShellDef> {
    let available = available();

    if let Some(id) = shell_id {
        if let Some(shell) = available.iter().find(|s| s.id == id) {
            return Some(shell.clone());
        }
    }

    available
        .iter()
        .find(|s| s.id == "cmd")
        .cloned()
        .or_else(|| available.first().cloned())
}