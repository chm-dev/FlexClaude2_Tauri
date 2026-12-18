// File extension → Monaco language id. Single source of truth, shared by:
//   - EditorComponent's file-backed load (pick the language from the path's
//     extension on mount), and
//   - the file-drop fallback (App.jsx `handleFileDrop`), where a dropped file
//     arrives with no path (WebView2 does not expose it) but still has a name,
//     so the tab can be highlighted from `File.name`'s extension.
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
  cs: 'csharp', sh: 'shell', bash: 'shell', ps1: 'shell',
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