//! Port of the Electron app's `src/shellConfig.js` (Windows and Unix branches).
//!
//! The list is an **ordered** array, not a map: the renderer maps it in order
//! and the fallback shell is "whatever is available" (`AGENTS.md` IPC
//! contract, plan §1.5). The Electron source gets that order for free from JS
//! object key insertion order (`shellConfig.js:289-293`); here it is explicit.
//!
//! Windows keeps the four cmd/pwsh/wps/wsl profiles, `where` existence checks
//! and OSC 7 cwd hooks. Unix (issue #27) mirrors `DEFAULT_SHELLS_UNIX`:
//! bash/zsh/fish/sh, `$SHELL` detected and reordered first, `/etc/shells`
//! extras after the defaults, and a pure PATH/executable-bit scan instead of
//! spawning `which`. Cwd tracking there comes from `/proc/<pid>/cwd`
//! (`pty/peb_cwd.rs`), so no prompt hooks are injected.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::OnceLock;

#[cfg(windows)]
use std::process::Command;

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
#[cfg(windows)]
fn defaults() -> Vec<ShellDef> {
    vec![
        ShellDef::new("cmd", "Command Prompt", "cmd.exe", &["/k"], "cmd"),
        ShellDef::new("powershell", "PowerShell 7", "pwsh.exe", &["-NoExit"], "powershell"),
        ShellDef::new("wps", "Windows PowerShell", "powershell.exe", &["-NoExit"], "powershell"),
        ShellDef::new("wsl", "WSL", "wsl.exe", &[], "wsl"),
    ]
}

/// The four Unix shells in the Electron order (`DEFAULT_SHELLS_UNIX`,
/// `shellConfig.js:48-85`).
#[cfg(not(windows))]
fn defaults() -> Vec<ShellDef> {
    vec![
        ShellDef::new("bash", "Bash", "bash", &[], "bash"),
        ShellDef::new("zsh", "Zsh", "zsh", &[], "zsh"),
        ShellDef::new("fish", "Fish", "fish", &[], "fish"),
        ShellDef::new("sh", "Sh", "sh", &[], "sh"),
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

#[cfg(windows)]
fn home_dir() -> Option<String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|p| p.to_string_lossy().into_owned())
}

#[cfg(not(windows))]
fn home_dir() -> Option<String> {
    std::env::var_os("HOME").map(|p| p.to_string_lossy().into_owned())
}

/// `shellConfig.js:144-160`: absolute paths are checked on disk, bare names
/// through `where`.
#[cfg(windows)]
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

/// Unix: a regular file (following symlinks) with at least one execute bit.
#[cfg(not(windows))]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;

    std::fs::metadata(path)
        .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// Unix: search a colon-separated `PATH` value for a bare name. Pure (the
/// caller injects the PATH), so tests use temp dirs instead of `set_var`.
#[cfg(not(windows))]
fn find_executable_in_path(name: &str, path_var: &str) -> Option<std::path::PathBuf> {
    for dir in std::env::split_paths(path_var) {
        if dir.as_os_str().is_empty() {
            continue;
        }
        let candidate = dir.join(name);
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }
    None
}

/// Unix: existence without a `which` subprocess (`shellConfig.js:144-160`
/// used `which`; issue #27 prefers the PATH/executable-bit scan).
#[cfg(not(windows))]
fn shell_exists(executable: &str) -> bool {
    let path = Path::new(executable);
    if path.is_absolute() {
        return is_executable_file(path);
    }
    std::env::var_os("PATH")
        .map(|path_var| find_executable_in_path(executable, &path_var.to_string_lossy()).is_some())
        .unwrap_or(false)
}

/// Unix: the absolute path to advertise in `SHELL` for the selected shell
/// (issue #27). An absolute executable is used as-is; a bare name is resolved
/// through `PATH`; if it cannot be resolved the configured executable is kept
/// (the spawn itself will fail with a clear error).
#[cfg(not(windows))]
pub fn resolve_executable(executable: &str) -> String {
    if Path::new(executable).is_absolute() {
        return executable.to_owned();
    }
    std::env::var_os("PATH")
        .and_then(|path_var| {
            find_executable_in_path(executable, &path_var.to_string_lossy())
        })
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| executable.to_owned())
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
#[cfg(windows)]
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
#[cfg(windows)]
const CMD_CWD_HOOK: &str =
    "if defined PROMPT (prompt $e]7;file:///$p$e\\%PROMPT%) else (prompt $e]7;file:///$p$e\\$p$g)";

/// F16: bash hook for WSL. Defines `__fc_osc7` (prints an OSC 7 file URI for
/// `$PWD`), exports the function and `PROMPT_COMMAND` so the `exec -l bash`
/// login shell imports both from the environment and fires the hook on every
/// prompt. `\033`/`\007` are literal — bash's printf interprets them.
#[cfg(windows)]
const WSL_CWD_HOOK: &str = r#"__fc_osc7() { printf '\033]7;file://%s\007' "$PWD"; }; export -f __fc_osc7; PROMPT_COMMAND=__fc_osc7; export PROMPT_COMMAND; exec -l bash"#;

/// F16: a Linux cwd is safe to embed in the WSL spawn command (single-quoted)
/// when it is absolute, bounded, and free of characters that could break out
/// of the quotes or the command line. Everything else (Windows paths, quotes,
/// `$`, backslash, control characters) is rejected — the split then falls back
/// to the shell default rather than risking a broken spawn. Windows uses it in
/// `commands/terminal.rs`; on Unix it remains for the shared unit tests.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn wsl_cwd_is_safe(p: &str) -> bool {
    !p.is_empty()
        && p.starts_with('/')
        && p.len() <= 4096
        && !p
            .chars()
            .any(|c| c == '\'' || c == '"' || c == '`' || c == '$' || c == '\\' || c < ' ')
}

/// Returns `shell` with the OSC 7 cwd hook added (F1/F16, Windows only).
/// `inherited_cwd` is the directory a split/new tab should start in; for WSL
/// it is a Linux path baked into the hook as a `cd`, for the other shells it
/// is ignored (the caller passes it to CreateProcess instead).
///
/// Unix (issue #27): no hooks are injected — the cwd is read from
/// `/proc/<pid>/cwd` (`pty/peb_cwd.rs`), so the shell is returned unchanged.
///
/// F11: custom profiles never match here (their ids are `custom-N` or
/// user-chosen but never `powershell`/`wps`/`cmd`/`wsl` — reserved ids are
/// rejected by [`normalize_custom`]), so they get no hook: their cwd stays
/// unknown and splits from them fall back to home.
pub fn with_cwd_hook(shell: &ShellDef, inherited_cwd: Option<&str>) -> ShellDef {
    #[cfg(windows)]
    {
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
    #[cfg(not(windows))]
    {
        let _ = inherited_cwd;
        shell.clone()
    }
}

/// Unix: `path.basename`-like shell id (`/bin/bash` → `bash`). `None` when the
/// path has no file name (`""`, `/`).
#[cfg(not(windows))]
fn shell_basename(path: &str) -> Option<&str> {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
}

/// Unix: shells that must never be offered or reserved as usable shells
/// (`/etc/shells` commonly lists them to document disabled login accounts).
#[cfg(not(windows))]
fn is_disabled_shell_name(name: &str) -> bool {
    matches!(name, "nologin" | "false")
}

#[cfg(not(windows))]
fn capitalize(name: &str) -> String {
    let mut chars = name.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

/// Unix `$SHELL` detection, mirroring `detectSystemShell` (`shellConfig.js:98-114`)
/// plus the issue #27 validation: the path must name an existing executable
/// and its basename must not be `nologin`/`false`. When the basename is a
/// default id **and that default's bare executable exists** (is on PATH), the
/// default's definition is reused (it is only reordered first); otherwise the
/// exact `$SHELL` path becomes the executable, so an off-PATH
/// `$SHELL=/opt/zsh/bin/zsh` is not replaced by a bare `zsh` that cannot
/// spawn. Pure: `exists` is injected so tests do not touch the environment.
#[cfg(not(windows))]
fn detected_shell(
    shell_env: Option<&str>,
    defaults: &[ShellDef],
    exists: &dyn Fn(&str) -> bool,
) -> Option<ShellDef> {
    let shell_path = shell_env.filter(|s| !s.is_empty())?;
    let name = shell_basename(shell_path)?;
    if is_disabled_shell_name(name) || !exists(shell_path) {
        return None;
    }
    if let Some(def) = defaults
        .iter()
        .find(|def| def.id == name && exists(&def.executable))
    {
        return Some(def.clone());
    }
    Some(ShellDef {
        id: name.to_owned(),
        name: capitalize(name),
        executable: shell_path.to_owned(),
        args: Vec::new(),
        cwd: "${HOMEPATH}".to_owned(),
        env: BTreeMap::new(),
        icon: name.to_owned(),
    })
}

/// Unix `/etc/shells` parser: trim each line, drop blanks, `#` comments,
/// non-absolute entries and `nologin`/`false` basenames. Existence and id
/// dedupe happen in [`build_available`]. Pure for tests.
#[cfg(not(windows))]
fn parse_etc_shells(content: &str) -> Vec<String> {
    content
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .filter(|line| Path::new(line).is_absolute())
        .filter(|line| {
            !shell_basename(line).is_some_and(is_disabled_shell_name)
        })
        .map(str::to_owned)
        .collect()
}

/// Unix: read `/etc/shells`; missing or unreadable is non-fatal (no extras).
#[cfg(not(windows))]
fn etc_shells() -> Vec<String> {
    std::fs::read_to_string("/etc/shells")
        .map(|content| parse_etc_shells(&content))
        .unwrap_or_default()
}

/// Unix available-shell construction, pure apart from the injected `exists`:
/// detected `$SHELL` first (its default definition when the basename matches
/// a default id), then the remaining existing defaults in order, then
/// `/etc/shells` extras after them. Dedupe is by id against everything already
/// emitted (and between extras); `nologin`/`false` and non-executable entries
/// are skipped.
#[cfg(not(windows))]
fn build_available(
    defaults: Vec<ShellDef>,
    shell_env: Option<&str>,
    etc_shells: &[String],
    exists: &dyn Fn(&str) -> bool,
) -> Vec<ShellDef> {
    let mut out: Vec<ShellDef> = Vec::new();

    if let Some(detected) = detected_shell(shell_env, &defaults, exists) {
        out.push(detected);
    }
    for shell in defaults {
        if exists(&shell.executable) && !out.iter().any(|s| s.id == shell.id) {
            out.push(shell);
        }
    }

    let mut extra_ids: Vec<String> = Vec::new();
    for line in etc_shells {
        let Some(name) = shell_basename(line) else {
            continue;
        };
        if is_disabled_shell_name(name)
            || !Path::new(line).is_absolute()
            || !exists(line)
            || out.iter().any(|s| s.id == name)
            || extra_ids.iter().any(|id| id == name)
        {
            continue;
        }
        extra_ids.push(name.to_owned());
        out.push(ShellDef {
            id: name.to_owned(),
            name: capitalize(name),
            executable: line.clone(),
            args: Vec::new(),
            cwd: "${HOMEPATH}".to_owned(),
            env: BTreeMap::new(),
            icon: name.to_owned(),
        });
    }

    out
}

/// Unix default selection: the `$SHELL` basename when it is available, else
/// the first available built-in (defaults order). Pure; [`get`] adds the
/// custom-profile fallback. `available` from [`available`] already starts with
/// the detected shell, but the explicit preference keeps this correct for any
/// list a caller passes.
#[cfg(not(windows))]
fn select_default(available: &[ShellDef], shell_env: Option<&str>) -> Option<ShellDef> {
    shell_env
        .and_then(shell_basename)
        .and_then(|id| available.iter().find(|s| s.id == id))
        .or_else(|| available.first())
        .cloned()
}

/// Available shells, in order. Computed once per process: the Electron app
/// re-runs `where`/`which` for every shell on each spawn, which is pure waste
/// and does not change anything observable within a session.
pub fn available() -> &'static [ShellDef] {
    static CACHE: OnceLock<Vec<ShellDef>> = OnceLock::new();
    CACHE.get_or_init(|| {
        #[cfg(windows)]
        {
            defaults()
                .into_iter()
                .filter(|shell| shell_exists(&shell.executable))
                .collect()
        }
        #[cfg(not(windows))]
        {
            let shell_env = std::env::var("SHELL").ok();
            build_available(defaults(), shell_env.as_deref(), &etc_shells(), &|executable| {
                shell_exists(executable)
            })
        }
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
    /// `${HOMEPATH}`); custom shells get no OSC 7 hook (`with_cwd_hook` is a
    /// no-op on Unix, where `/proc/<pid>/cwd` covers every shell). On Windows
    /// they have no PEB hook either, so splits from them fall back to home.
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
#[cfg(windows)]
fn is_builtin_id(id: &str) -> bool {
    matches!(id, "cmd" | "powershell" | "wps" | "wsl")
}

/// Unix built-in ids: the defaults plus every shell actually exposed by
/// `$SHELL` detection and `/etc/shells` extras, so a custom profile cannot
/// shadow one and make the picker ambiguous.
#[cfg(not(windows))]
fn is_builtin_id(id: &str) -> bool {
    defaults().iter().any(|shell| shell.id == id)
        || available().iter().any(|shell| shell.id == id)
}

/// F11: validate and normalise a stored profile list before it is persisted:
/// trim name/executable, reject empty name/executable, reserved or duplicate
/// ids, and assign `custom-N` ids (first free number) to entries that carry
/// none. Pure, so the command layer and tests share it.
pub fn normalize_custom(input: &[CustomShell]) -> Result<Vec<CustomShell>, String> {
    // Reserved ids: the defaults on Windows (unchanged — no `where` probe
    // here); on Unix the defaults plus every exposed built-in (`$SHELL`
    // detection and `/etc/shells` extras).
    #[cfg(windows)]
    let mut used: Vec<String> = defaults().iter().map(|s| s.id.clone()).collect();
    #[cfg(not(windows))]
    let mut used: Vec<String> = defaults()
        .iter()
        .chain(available().iter())
        .map(|s| s.id.clone())
        .collect();
    used.sort();
    used.dedup();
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
        } else if is_builtin_id(&id) {
            return Err(format!("'{id}' is a built-in shell id and cannot be reused"));
        } else if used.contains(&id) {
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
    for shell in custom {
        // Never emit duplicate ids, even from a hand-edited config that
        // bypassed `normalize_custom` (issue #27).
        if out.iter().any(|existing| existing.id == shell.id) {
            continue;
        }
        let def = shell.to_shell_def();
        if shell_exists(&def.executable) {
            out.push(def);
        }
    }
    out
}

/// `getShellConfig` (`shellConfig.js:271-282`): the requested id if available
/// (built-in first, then a custom profile), otherwise the default: on Windows
/// `cmd` then the first available; on Unix the `$SHELL` basename when
/// available, then the first available built-in, then the first existing
/// custom profile. F11: `custom` holds the stored user profiles.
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

    #[cfg(windows)]
    let default = available
        .iter()
        .find(|s| s.id == "cmd")
        .cloned()
        .or_else(|| available.first().cloned());
    #[cfg(not(windows))]
    let default = select_default(available, std::env::var("SHELL").ok().as_deref());

    default.or_else(|| {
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
        #[cfg(windows)]
        for id in ["cmd", "powershell", "wps", "wsl"] {
            assert!(normalize_custom(&[profile(id, "X", "x.exe")]).is_err());
        }
        #[cfg(not(windows))]
        for id in ["bash", "zsh", "fish", "sh"] {
            let err = normalize_custom(&[profile(id, "X", "x")]).unwrap_err();
            assert!(err.contains("built-in"), "{id}: {err}");
        }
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
    #[cfg(windows)]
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
    #[cfg(windows)]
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

    // ── issue #27: Unix shell detection and ordering ──────────────────────

    #[cfg(not(windows))]
    fn unique_temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "fct-shells-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Unix defaults mirror `DEFAULT_SHELLS_UNIX` (`shellConfig.js:48-85`):
    /// order, names, icons, args, cwd and env.
    #[cfg(not(windows))]
    #[test]
    fn unix_defaults_match_electron_order_and_names() {
        let defaults = defaults();
        let ids: Vec<&str> = defaults.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["bash", "zsh", "fish", "sh"]);
        let names: Vec<&str> = defaults.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, vec!["Bash", "Zsh", "Fish", "Sh"]);
        for shell in &defaults {
            assert_eq!(shell.executable, shell.id);
            assert_eq!(shell.icon, shell.id);
            assert_eq!(shell.cwd, "${HOMEPATH}");
            assert!(shell.args.is_empty());
            assert!(shell.env.is_empty());
        }
    }

    /// `/etc/shells`: comments, blank lines, `nologin`/`false` and
    /// non-absolute entries are dropped; surviving paths are trimmed and
    /// returned in file order.
    #[cfg(not(windows))]
    #[test]
    fn etc_shells_parser_filters_comments_and_disabled_shells() {
        let content = concat!(
            "# /etc/shells: valid login shells\n",
            "\n",
            "  /bin/bash  \n",
            "/usr/bin/zsh\n",
            "/usr/sbin/nologin\n",
            "/bin/false\n",
            "/usr/bin/false\n",
            "relative/zsh\n",
            "/usr/bin/dash\n",
        );
        assert_eq!(
            parse_etc_shells(content),
            vec!["/bin/bash", "/usr/bin/zsh", "/usr/bin/dash"]
        );
    }

    /// PATH scan: only regular files with an execute bit qualify; directories
    /// and non-executable files are skipped, and later PATH dirs are searched
    /// when an earlier one has a non-executable match.
    #[cfg(not(windows))]
    #[test]
    fn path_scan_requires_a_regular_executable_file() {
        use std::os::unix::fs::PermissionsExt;

        let dir = unique_temp_dir("path");
        let first = dir.join("first");
        let second = dir.join("second");
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();

        let exec = second.join("myshell");
        std::fs::write(&exec, b"#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&exec, std::fs::Permissions::from_mode(0o755)).unwrap();
        let noexec = first.join("myshell");
        std::fs::write(&noexec, b"#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&noexec, std::fs::Permissions::from_mode(0o644)).unwrap();
        std::fs::create_dir(first.join("adir")).unwrap();

        let path_var = std::env::join_paths([&first, &second])
            .unwrap()
            .to_string_lossy()
            .into_owned();
        // The non-executable entry in the first dir does not shadow the
        // executable one in the second.
        assert_eq!(
            find_executable_in_path("myshell", &path_var),
            Some(exec.clone())
        );
        assert_eq!(find_executable_in_path("missing", &path_var), None);
        assert_eq!(find_executable_in_path("adir", &path_var), None);
        assert!(is_executable_file(&second.join("myshell")));
        assert!(!is_executable_file(&noexec));
        assert!(!is_executable_file(&first.join("adir")));

        // An absolute executable path is checked directly (no PATH scan).
        assert!(shell_exists(exec.to_str().unwrap()));
        assert!(!shell_exists(noexec.to_str().unwrap()));

        std::fs::remove_dir_all(&dir).ok();
    }

    /// A detected `$SHELL` whose basename matches a default id goes first and,
    /// when that default's bare executable is on PATH, uses the default's
    /// definition (the `zsh` default here, not the exact `/usr/bin/zsh` path);
    /// the remaining available defaults follow in order.
    #[cfg(not(windows))]
    #[test]
    fn detected_default_shell_is_reordered_first_with_default_definition() {
        let exists = |executable: &str| {
            matches!(
                executable,
                "bash" | "zsh" | "sh" | "/usr/bin/zsh" | "/usr/bin/dash"
            )
        };
        let etc = vec![
            "/usr/bin/zsh".to_owned(),
            "/bin/bash".to_owned(),
            "/usr/bin/dash".to_owned(),
        ];
        let out = build_available(defaults(), Some("/usr/bin/zsh"), &etc, &exists);
        let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["zsh", "bash", "sh", "dash"]);
        // The default definition: bare `zsh` executable, default name/icon.
        assert_eq!(out[0].executable, "zsh");
        assert_eq!(out[0].name, "Zsh");
        assert_eq!(out[0].icon, "zsh");
        // /etc/shells extras: capitalized basename, exact path, no args.
        assert_eq!(out[3].name, "Dash");
        assert_eq!(out[3].executable, "/usr/bin/dash");
        assert!(out[3].args.is_empty());
    }

    /// A default-id `$SHELL` whose bare executable is NOT on PATH uses the
    /// exact `$SHELL` path instead of the default's bare `zsh` (which would
    /// not spawn); reorder and id-dedupe rules still apply.
    #[cfg(not(windows))]
    #[test]
    fn detected_default_shell_off_path_uses_exact_shell_path() {
        let exists = |executable: &str| {
            matches!(
                executable,
                "bash" | "sh" | "/opt/zsh/bin/zsh" | "/usr/bin/dash"
            )
        };
        let etc = vec![
            "/opt/zsh/bin/zsh".to_owned(),
            "/usr/bin/dash".to_owned(),
        ];
        let out = build_available(defaults(), Some("/opt/zsh/bin/zsh"), &etc, &exists);
        let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["zsh", "bash", "sh", "dash"]);
        assert_eq!(out[0].executable, "/opt/zsh/bin/zsh");
        assert_eq!(out[0].name, "Zsh");
        assert_eq!(out[0].icon, "zsh");
        assert_eq!(out[0].cwd, "${HOMEPATH}");
        assert!(out[0].args.is_empty());
        assert!(out[0].env.is_empty());
    }

    /// A detected `$SHELL` outside the defaults becomes a shell of its own:
    /// id/icon = basename, capitalized name, exact path, no args. Detection
    /// requires the executable to exist and rejects `nologin`/`false`.
    #[cfg(not(windows))]
    #[test]
    fn detected_unknown_shell_uses_exact_path_and_rejects_disabled() {
        let exists = |executable: &str| {
            matches!(
                executable,
                "bash" | "sh" | "/opt/custom/ksh" | "/usr/sbin/nologin" | "/bin/false"
            )
        };
        let out = build_available(defaults(), Some("/opt/custom/ksh"), &[], &exists);
        let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["ksh", "bash", "sh"]);
        assert_eq!(out[0].name, "Ksh");
        assert_eq!(out[0].executable, "/opt/custom/ksh");
        assert_eq!(out[0].icon, "ksh");
        assert_eq!(out[0].cwd, "${HOMEPATH}");
        assert!(out[0].args.is_empty());
        assert!(out[0].env.is_empty());

        // Disabled or missing $SHELL paths are ignored (defaults only).
        for shell in ["/usr/sbin/nologin", "/bin/false", "/does/not/exist"] {
            let out = build_available(defaults(), Some(shell), &[], &exists);
            let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
            assert_eq!(ids, vec!["bash", "sh"], "$SHELL={shell}");
        }
    }

    /// `/etc/shells` extras are added after the available defaults; entries
    /// whose id is already present (detected, default or an earlier extra),
    /// whose file is not executable, or whose basename is disabled are skipped.
    #[cfg(not(windows))]
    #[test]
    fn etc_shells_extras_append_after_defaults_without_duplicate_ids() {
        let exists = |executable: &str| {
            matches!(
                executable,
                "bash" | "sh" | "/usr/bin/dash" | "/bin/rbash" | "/usr/bin/false"
            )
        };
        let etc = vec![
            "/bin/bash".to_owned(),
            "/usr/bin/dash".to_owned(),
            "/bin/rbash".to_owned(),
            "/usr/bin/dash".to_owned(),
            "/usr/bin/false".to_owned(),
            "/usr/sbin/nologin".to_owned(),
            "/missing/ksh".to_owned(),
        ];
        let out = build_available(defaults(), None, &etc, &exists);
        let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["bash", "sh", "dash", "rbash"]);
    }

    #[cfg(not(windows))]
    #[test]
    fn unix_default_selection_prefers_detected_shell_then_first_available() {
        let shell = |id: &str| ShellDef::new(id, id, id, &[], id);
        let available = [shell("bash"), shell("zsh"), shell("sh")];

        // Detected basename available → it wins even when not first.
        assert_eq!(
            select_default(&available, Some("/bin/zsh")).unwrap().id,
            "zsh"
        );
        // Detected basename unavailable → first available (defaults order).
        assert_eq!(
            select_default(&available, Some("/opt/ksh")).unwrap().id,
            "bash"
        );
        // No $SHELL / empty $SHELL → first available.
        assert_eq!(select_default(&available, None).unwrap().id, "bash");
        assert_eq!(select_default(&available, Some("")).unwrap().id, "bash");
        assert!(select_default(&[], Some("/bin/bash")).is_none());
    }

    /// Unix reserves the defaults and every exposed built-in (including
    /// `/etc/shells` extras and a non-default `$SHELL`); custom ids stay free.
    #[cfg(not(windows))]
    #[test]
    fn unix_reserved_ids_include_exposed_builtins() {
        for shell in available() {
            assert!(
                normalize_custom(&[profile(&shell.id, "Dup", shell.executable.as_str())]).is_err(),
                "'{}' is an exposed built-in and must be reserved",
                shell.id
            );
        }
        assert!(normalize_custom(&[profile("my-shell", "Mine", "dash")]).is_ok());
    }

    /// `available_with_custom` never emits duplicate ids, even with a stored
    /// custom profile that collides with a built-in or an earlier profile.
    #[cfg(not(windows))]
    #[test]
    fn available_with_custom_never_duplicates_ids() {
        let custom = vec![
            profile("bash", "Shadow", "bash"),
            profile("custom-1", "Mine", "bash"),
            profile("custom-1", "Mine Again", "bash"),
        ];
        let merged = available_with_custom(&custom);
        let mut ids: Vec<String> = merged.iter().map(|s| s.id.clone()).collect();
        let mut deduped = ids.clone();
        deduped.sort();
        deduped.dedup();
        ids.sort();
        assert_eq!(ids, deduped, "duplicate ids in merged list");
        assert_eq!(
            merged.iter().filter(|s| s.id == "bash").count(),
            1,
            "only the built-in bash should be listed"
        );
        assert!(merged.iter().any(|s| s.id == "custom-1"));
    }

    /// Unix injects no OSC 7 prompt hooks: the shell comes back unchanged,
    /// custom or built-in.
    #[cfg(not(windows))]
    #[test]
    fn unix_with_cwd_hook_is_a_noop() {
        let bash = ShellDef::new("bash", "Bash", "bash", &[], "bash");
        let hooked = with_cwd_hook(&bash, Some("/tmp/project"));
        assert!(hooked.args.is_empty());
        assert_eq!(hooked.executable, "bash");

        let custom = ShellDef::new("custom-1", "My Shell", "/opt/myshell", &["--login"], "custom");
        let hooked = with_cwd_hook(&custom, Some("/tmp/project"));
        assert_eq!(hooked.args, vec!["--login"]);
        assert_eq!(hooked.executable, "/opt/myshell");
    }
}
