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
#[cfg(windows)]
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

/// F1/F16: cwd-tracking hooks. Each built-in shell gets a spawn-time hook
/// that reports its working directory over OSC 7 (`ESC ] 7 ; file://… `),
/// which the PTY reader parses (`pty/session.rs`) so a split or new tab can
/// inherit it. Custom shells (`custom-N`) get no hook (F11): their cwd stays
/// unknown and splits from them fall back to home.
///
/// - **pwsh/wps** (F1): a `-Command` preamble wraps the `prompt` function so
///   every prompt render writes an OSC 7 file URI. The wrapper *chains* to the
///   user's prompt (profile or built-in default) — it never replaces it — and
///   is installed after the profile loads, so it wins over profile prompts
///   without clobbering them.
/// - **cmd** (F16): `cmd /k` gains a `prompt` command whose template opens
///   with an OSC 7 sequence (`$e]7;file:///$p$e\` — `$e` is ESC, `$p` the
///   current drive+path with backslashes, terminated by ST `$e\`). An
///   `if defined PROMPT` guard chains to a user-set `%PROMPT%` instead of
///   clobbering it; otherwise the default `$p$g` prompt is used. The scanner
///   normalises the backslashes (`C:\x` → `C:/x`).
/// - **wsl** (F16): `wsl.exe -e bash -c '<hook>'` defines a `__fc_osc7`
///   function (prints OSC 7 for `$PWD`), exports it and `PROMPT_COMMAND`, then
///   `exec -l bash` — the login shell imports both from the environment
///   (verified: bash imports `PROMPT_COMMAND` from env) and fires the hook on
///   every prompt. The reported cwd is a Linux path, which the scanner accepts.
///   An inherited Linux cwd is prepended as `cd -- '<path>' 2>/dev/null` so a
///   split starts there; a stale path falls back to the default, not an error.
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

/// F16: cmd.exe prompt template that opens with an OSC 7 file URI. `$e` is
/// ESC, `$p` the current drive+path (backslashes), `$g` `>`. The
/// `if defined PROMPT` guard preserves a user-set `%PROMPT%`; the else branch
/// reproduces the default `$P$G` prompt. Passed as the single argument of
/// `cmd /k` (the built-in's base args are `["/k"]`).
const CMD_CWD_HOOK: &str =
    "if defined PROMPT (prompt $e]7;file:///$p$e\\%PROMPT%) else (prompt $e]7;file:///$p$e\\$p$g)";

/// F16: bash hook for WSL. Defines `__fc_osc7` (prints an OSC 7 file URI for
/// `$PWD`), exports the function and `PROMPT_COMMAND` so the `exec -l bash`
/// login shell imports both from the environment and fires the hook on every
/// prompt. `\033`/`\007` are literal — bash's printf interprets them.
const WSL_CWD_HOOK: &str = r#"__fc_osc7() { printf '\033]7;file://%s\007' "$PWD"; }; export -f __fc_osc7; PROMPT_COMMAND=__fc_osc7; export PROMPT_COMMAND; exec -l bash"#;

/// F16: a Linux cwd is safe to embed in the WSL spawn command (single-quoted)
/// when it is absolute, bounded, and free of characters that could break out
/// of the quotes or the command line. Everything else (Windows paths, quotes,
/// `$`, backslash, control characters) is rejected — the split then falls back
/// to the shell default rather than risking a broken spawn.
pub fn wsl_cwd_is_safe(p: &str) -> bool {
    !p.is_empty()
        && p.starts_with('/')
        && p.len() <= 4096
        && !p
            .chars()
            .any(|c| c == '\'' || c == '"' || c == '`' || c == '$' || c == '\\' || c < ' ')
}

/// Returns `shell` with the OSC 7 cwd hook added (F1/F16). `inherited_cwd` is
/// the directory a split/new tab should start in; for WSL it is a Linux path
/// baked into the hook as a `cd`, for the other shells it is ignored (the
/// caller passes it to CreateProcess instead).
///
/// F11: custom profiles never match here (their ids are `custom-N` or
/// user-chosen but never `powershell`/`wps`/`cmd`/`wsl` — reserved ids are
/// rejected by [`normalize_custom`]), so they get no hook: their cwd stays
/// unknown and splits from them fall back to home.
pub fn with_cwd_hook(shell: &ShellDef, inherited_cwd: Option<&str>) -> ShellDef {
    let mut out = shell.clone();
    match shell.id.as_str() {
        "powershell" | "wps" => {
            out.args.push("-Command".to_owned());
            out.args.push(CWD_HOOK.to_owned());
        }
        "cmd" => {
            // Base args are `["/k"]`; the hook is the command `/k` runs.
            out.args.push(CMD_CWD_HOOK.to_owned());
        }
        "wsl" => {
            out.args.push("-e".to_owned());
            out.args.push("bash".to_owned());
            out.args.push("-c".to_owned());
            let hook = match inherited_cwd {
                Some(p) if wsl_cwd_is_safe(p) => {
                    format!("cd -- '{p}' 2>/dev/null; {WSL_CWD_HOOK}")
                }
                _ => WSL_CWD_HOOK.to_owned(),
            };
            out.args.push(hook);
        }
        _ => {}
    }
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

/// F11 (plan §7): a user-defined shell profile, stored under the top-level
/// `shells` key of `config.json` — the key the Electron app defined but never
/// wrote (`shellConfig.js:235-237`, `main.js:21`; plan §1.6/C9). Unlike the
/// Electron shape (a map that could also *override* built-ins), built-ins are
/// immutable here and this is a plain ordered list of additions.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomShell {
    /// Backend-assigned `custom-N` when the renderer sends none; reserved and
    /// duplicate ids are rejected by [`normalize_custom`].
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub executable: String,
    #[serde(default)]
    pub args: Vec<String>,
}

impl CustomShell {
    /// The picker/spawn view. `cwd` follows the built-in convention (home via
    /// `${HOMEPATH}`); custom shells get no OSC 7 hook, so splits from them
    /// fall back to home (see [`with_cwd_hook`]).
    fn to_shell_def(&self) -> ShellDef {
        ShellDef {
            id: self.id.clone(),
            name: self.name.clone(),
            executable: self.executable.clone(),
            args: self.args.clone(),
            cwd: "${HOMEPATH}".to_owned(),
            env: BTreeMap::new(),
            icon: "custom".to_owned(),
        }
    }
}

/// Built-in ids are reserved: built-ins stay immutable (F11).
fn is_builtin_id(id: &str) -> bool {
    matches!(id, "cmd" | "powershell" | "wps" | "wsl")
}

/// F11: validate and normalise a stored profile list before it is persisted:
/// trim name/executable, reject empty name/executable, reserved or duplicate
/// ids, and assign `custom-N` ids (first free number) to entries that carry
/// none. Pure, so the command layer and tests share it.
pub fn normalize_custom(input: &[CustomShell]) -> Result<Vec<CustomShell>, String> {
    let mut used: Vec<String> = defaults().iter().map(|s| s.id.clone()).collect();
    let mut out = Vec::new();
    let mut next = 1;
    for shell in input {
        let name = shell.name.trim().to_owned();
        let executable = shell.executable.trim().to_owned();
        if name.is_empty() {
            return Err("shell name must not be empty".to_owned());
        }
        if executable.is_empty() {
            return Err("shell executable must not be empty".to_owned());
        }
        let mut id = shell.id.trim().to_owned();
        if id.is_empty() {
            loop {
                let candidate = format!("custom-{next}");
                next += 1;
                if !used.contains(&candidate) {
                    id = candidate;
                    break;
                }
            }
        } else if used.contains(&id) {
            if is_builtin_id(&id) {
                return Err(format!("'{id}' is a built-in shell id and cannot be reused"));
            }
            return Err(format!("duplicate shell id '{id}'"));
        }
        used.push(id.clone());
        out.push(CustomShell {
            id,
            name,
            executable,
            args: shell.args.clone(),
        });
    }
    Ok(out)
}

/// F11: the picker list — built-ins (already existence-filtered by
/// [`available`]) followed by the user profiles whose executable exists, so
/// the TopBar and the Settings default-shell dropdown pick both up unchanged.
/// Like the built-ins, profiles whose executable is missing are hidden rather
/// than offered as dead entries (Electron `getAvailableShells` behaviour).
pub fn available_with_custom(custom: &[CustomShell]) -> Vec<ShellDef> {
    let mut out = available().to_vec();
    out.extend(
        custom
            .iter()
            .map(CustomShell::to_shell_def)
            .filter(|shell| shell_exists(&shell.executable)),
    );
    out
}

/// `getShellConfig` (`shellConfig.js:271-282`): the requested id if available
/// (built-in first, then a custom profile), otherwise the default id (`cmd` on
/// Windows), otherwise the first available. F11: `custom` holds the stored
/// user profiles.
pub fn get(shell_id: Option<&str>, custom: &[CustomShell]) -> Option<ShellDef> {
    let available = available();

    if let Some(id) = shell_id {
        if let Some(shell) = available.iter().find(|s| s.id == id) {
            return Some(shell.clone());
        }
        if let Some(shell) = custom
            .iter()
            .find(|s| s.id == id && shell_exists(&s.executable))
        {
            return Some(shell.to_shell_def());
        }
    }

    available
        .iter()
        .find(|s| s.id == "cmd")
        .cloned()
        .or_else(|| available.first().cloned())
        .or_else(|| {
            custom
                .iter()
                .find(|s| shell_exists(&s.executable))
                .map(CustomShell::to_shell_def)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(id: &str, name: &str, executable: &str) -> CustomShell {
        CustomShell {
            id: id.to_owned(),
            name: name.to_owned(),
            executable: executable.to_owned(),
            args: vec![],
        }
    }

    /// F11: missing ids get the first free `custom-N`; explicit ids survive
    /// and are trimmed.
    #[test]
    fn normalize_assigns_missing_ids() {
        let out = normalize_custom(&[
            profile("", " Git Bash ", " bash.exe "),
            profile("my-shell", "My Shell", "shell.exe"),
            profile("", "Second", "two.exe"),
        ])
        .unwrap();

        assert_eq!(out[0].id, "custom-1");
        assert_eq!(out[0].name, "Git Bash");
        assert_eq!(out[0].executable, "bash.exe");
        assert_eq!(out[1].id, "my-shell");
        assert_eq!(out[2].id, "custom-2");
    }

    /// F11: built-in ids are reserved, duplicates are rejected, empty
    /// name/executable are rejected.
    #[test]
    fn normalize_rejects_reserved_duplicate_and_empty() {
        assert!(normalize_custom(&[profile("cmd", "X", "x.exe")]).is_err());
        assert!(normalize_custom(&[profile("wsl", "X", "x.exe")]).is_err());
        assert!(normalize_custom(&[profile("custom-1", "A", "a.exe"), profile("custom-1", "B", "b.exe")]).is_err());
        assert!(normalize_custom(&[profile("", "  ", "x.exe")]).is_err());
        assert!(normalize_custom(&[profile("", "Name", " ")])
            .unwrap_err()
            .contains("executable"));
    }

    /// F11: an explicit id may not collide with an auto-assigned one (the
    /// first free number is consumed in list order, so the explicit id then
    /// reads as a duplicate and the whole save is rejected).
    #[test]
    fn normalize_rejects_explicit_id_colliding_with_auto_assignment() {
        assert!(
            normalize_custom(&[profile("", "A", "a.exe"), profile("custom-1", "B", "b.exe")])
                .is_err()
        );
    }

    /// F16: only absolute, quote-free, bounded Linux paths are safe to embed
    /// in the WSL spawn command; everything else falls back to the default.
    #[test]
    fn wsl_cwd_safety() {
        assert!(wsl_cwd_is_safe("/home/user"));
        assert!(wsl_cwd_is_safe("/mnt/c/dev/AI/FlexClaude2_RUST"));
        assert!(wsl_cwd_is_safe("/home/my dir/project"));
        assert!(!wsl_cwd_is_safe(""));
        assert!(!wsl_cwd_is_safe("C:\\Users")); // Windows path
        assert!(!wsl_cwd_is_safe("relative/path")); // not absolute
        assert!(!wsl_cwd_is_safe("/home/user'; rm -rf /")); // quote breakout
        assert!(!wsl_cwd_is_safe("/home/$(whoami)")); // command substitution
        assert!(!wsl_cwd_is_safe("/home/user\n/etc")); // newline
        assert!(!wsl_cwd_is_safe(&"/".repeat(5000))); // over the length cap
    }

    /// F1/F16: each built-in shell gets its hook; custom shells get none.
    #[test]
    fn with_cwd_hook_per_shell() {
        let cmd = ShellDef::new("cmd", "Command Prompt", "cmd.exe", &["/k"], "cmd");
        assert_eq!(with_cwd_hook(&cmd, None).args, vec!["/k", CMD_CWD_HOOK]);

        let pwsh = ShellDef::new("powershell", "PowerShell 7", "pwsh.exe", &["-NoExit"], "powershell");
        let hooked = with_cwd_hook(&pwsh, None);
        assert_eq!(hooked.args.len(), 3);
        assert_eq!(hooked.args[1], "-Command");
        assert_eq!(hooked.args[2], CWD_HOOK);

        let wsl = ShellDef::new("wsl", "WSL", "wsl.exe", &[], "wsl");
        assert_eq!(
            with_cwd_hook(&wsl, None).args,
            vec!["-e", "bash", "-c", WSL_CWD_HOOK]
        );

        // Custom shell: no hook (F11).
        let custom = ShellDef::new("custom-1", "Git Bash", "bash.exe", &[], "custom");
        assert_eq!(with_cwd_hook(&custom, None).args, Vec::<String>::new());
    }

    /// F16: a safe inherited Linux cwd is baked into the WSL hook as a `cd`;
    /// an unsafe one (or a Windows path) is ignored.
    #[test]
    fn with_cwd_hook_wsl_inherits_cwd() {
        let wsl = ShellDef::new("wsl", "WSL", "wsl.exe", &[], "wsl");

        let hooked = with_cwd_hook(&wsl, Some("/home/user/proj"));
        assert_eq!(hooked.args.len(), 4);
        assert_eq!(
            hooked.args[3],
            format!("cd -- '/home/user/proj' 2>/dev/null; {WSL_CWD_HOOK}")
        );

        // Windows path: not a safe WSL cwd → no cd prefix.
        assert_eq!(with_cwd_hook(&wsl, Some("C:\\Users")).args[3], WSL_CWD_HOOK);
        // Unsafe Linux path (quote breakout): no cd prefix.
        assert_eq!(
            with_cwd_hook(&wsl, Some("/home/x'; rm -rf /")).args[3],
            WSL_CWD_HOOK
        );
    }
}
