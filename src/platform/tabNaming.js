// Tab-naming convention (user request, post-M6). Pure helpers, no DOM.
//
// - Generic/component tabs are capitalized: `Terminal`, `Editor`,
//   `Spreadsheet` — with the existing ` 2`, ` 3` suffix scheme. The suffix
//   is layout-derived (F22): it only appears when a tab with that base name
//   is actually on the layout, never from a per-session counter.
// - Shell-named terminal tabs reflect the shell's name: built-ins keep the
//   SHELL_TAB_NAMES values; custom F11 shell profiles use their configured
//   name, lowercased (profile "Git Bash" → tab `git bash`). Unknown/absent
//   shellId falls back to `Terminal`.
// - Layouts saved before the convention carry lowercase generic seed names
//   ("terminal", "editor 2"); `capitalizeGenericTabName` restores them on
//   load without touching user-renamed tabs.

// Built-in shell ids → tab base names. Windows: `powershell` is pwsh 7+,
// `wps` is Windows PowerShell 5.1 → shown as "windows powershell" to keep the
// two distinguishable. Linux: `bash`, `zsh`, `fish` and the POSIX `sh` keep
// their own names. Any other Linux shell detected from `$SHELL` /
// `/etc/shells` (and custom F11 profiles) is not in this map; it takes the
// lowercased profile-name path in `terminalTabBaseName`.
export const SHELL_TAB_NAMES = {
  cmd: 'cmd',
  powershell: 'powershell',
  wps: 'windows powershell',
  wsl: 'wsl',
  bash: 'bash',
  zsh: 'zsh',
  fish: 'fish',
  sh: 'sh',
};

// Exact generic-lowercase tab names eligible for load-time capitalization.
// Case-sensitive: only fully-lowercase matches ("terminal", "editor 2") are
// renamed — user names (file names, "git bash", "Terminal") never match.
const GENERIC_TAB_NAME_RE = /^(terminal|editor|spreadsheet)( \d+)?$/;

// Base name for a new terminal tab: built-in map first, then the custom shell
// profile's name lowercased (`shellNames` is the id→name map built from
// `get_available_shells`), then the generic `Terminal` fallback.
export const terminalTabBaseName = (shellId, shellNames = {}) => {
  if (shellId && Object.hasOwn(SHELL_TAB_NAMES, shellId)) {
    return SHELL_TAB_NAMES[shellId];
  }
  if (shellId && Object.hasOwn(shellNames ?? {}, shellId)) {
    const trimmed = String(shellNames[shellId] ?? '').trim().toLowerCase();
    if (trimmed) return trimmed;
  }
  return 'Terminal';
};

// `base` when unused, else the first free "base N" suffix (N starting at 2).
export const nextFreeSuffixedName = (base, usedNames) => {
  if (!usedNames?.has?.(base)) return base;
  let n = 2;
  while (usedNames.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
};

// F22: generic component tabs (editor, spreadsheet) are named after the
// component with the first free " N" suffix — derived from the names
// currently on the layout (`usedNames`), not from a per-session counter.
// Create → close → create yields "Editor" again; "Editor 2" only appears
// when an "Editor" tab is actually present. File-backed editor tabs are
// named after the file and never block the generic base name.
export const GENERIC_COMPONENT_BASE_NAMES = {
  editor: 'Editor',
  spreadsheet: 'Spreadsheet',
};

export const nextGenericTabName = (component, usedNames) => {
  const base = GENERIC_COMPONENT_BASE_NAMES[component]
    ?? (typeof component === 'string' && component
      ? component.charAt(0).toUpperCase() + component.slice(1)
      : 'Tab');
  return nextFreeSuffixedName(base, usedNames);
};

// Load-time migration: capitalize generic lowercase seed names; every other
// name passes through unchanged.
export const capitalizeGenericTabName = (name) => {
  if (typeof name !== 'string' || !GENERIC_TAB_NAME_RE.test(name)) return name;
  return name.charAt(0).toUpperCase() + name.slice(1);
};
