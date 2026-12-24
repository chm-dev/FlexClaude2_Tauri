// File extension → Monaco language id. Single source of truth, shared by:
//   - EditorComponent's file-backed load (pick the language from the path's
//     extension on mount — both the layout-restore read and the Open-dialog /
//     native drag-drop path, where App.jsx pre-reads the content), and
//   - the editor's language dropdown (`editorLanguageOptions` below), so every
//     id the map can produce is selectable and not just displayable (bug 8).
//
// Unknown extensions map to nothing — callers fall back to plaintext (the
// editor's default) or leave the language untouched.

export const EXT_LANGUAGE_MAP = {
  rs: 'rust',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  json: 'json', md: 'markdown', markdown: 'markdown',
  py: 'python', toml: 'ini', ini: 'ini', cfg: 'ini',
  yaml: 'yaml', yml: 'yaml',
  html: 'html', htm: 'html', css: 'css', scss: 'scss',
  xml: 'xml', sql: 'sql', php: 'php', go: 'go', java: 'java',
  c: 'c', h: 'c', cpp: 'cpp', cxx: 'cpp', cc: 'cpp', hpp: 'cpp',
  cs: 'csharp', sh: 'shell', bash: 'shell',
  // Bug 8: Windows batch and PowerShell are first-class Monaco languages
  // (`bat`, `powershell` — monaco-editor registers both, the former with the
  // extensions .bat/.cmd). The user's restored file-backed tabs are .bat/.cmd,
  // which had no mapping and fell through to plaintext on launch.
  bat: 'bat', cmd: 'bat',
  ps1: 'powershell', psm1: 'powershell', psd1: 'powershell',
};

// Language id for a file name or path, or undefined when there is no
// recognisable extension. Matches the editor's load-time extraction: the last
// dot-segment, lowercased. A name with no dot (or a dot only in a directory
// component) yields undefined rather than a bogus extension.
export function languageForFileName(name) {
  if (!name || typeof name !== 'string') return undefined;
  const parts = name.split('.');
  if (parts.length < 2) return undefined;
  const ext = parts[parts.length - 1].toLowerCase();
  return EXT_LANGUAGE_MAP[ext];
}

// Curated base list for the editor's language dropdown — the familiar order,
// kept independent of the extension map so adding a mapping never reshuffles
// the menu. `plaintext` stays here even though no extension maps to it: it is
// the fallback for unknown extensions and must remain selectable.
const BASE_EDITOR_LANGUAGES = [
  'javascript', 'typescript', 'python', 'java', 'csharp', 'cpp', 'c',
  'html', 'css', 'json', 'xml', 'markdown', 'sql', 'php', 'go', 'rust',
  'plaintext', 'ini', 'yaml', 'shell', 'scss',
];

// Every language id the editor can display, in dropdown order: the base list
// first, then any id the extension map can produce that is not already in it.
// Bug 8: a restored file-backed tab resolves its language from the extension,
// so that id must be present as a selectable option — otherwise the dropdown
// shows a value with no matching <option> (and the user cannot switch back).
// Pure + deterministic; EditorComponent calls it once at module load.
export function editorLanguageOptions() {
  const options = [...BASE_EDITOR_LANGUAGES];
  for (const id of Object.values(EXT_LANGUAGE_MAP)) {
    if (!options.includes(id)) options.push(id);
  }
  return options;
}