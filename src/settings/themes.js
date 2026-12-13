// Terminal colour presets for the settings UI (plan §7 backlog, D23).
//
// The ids are validated by the Rust `settings` module
// (src-tauri/src/settings.rs, `THEMES`) — keep the two lists in sync; the
// Rust test `themes_list_matches_the_renderer_presets` fails if they drift.
//
// Only the fields xterm needs for legibility are set per preset: background,
// foreground, cursor, selection, and the eight basic ANSI colours (the light
// theme would otherwise be unreadable — xterm's built-in ANSI palette assumes
// a dark background). Bright colours fall back to xterm defaults except where
// a preset needs them.
//
// The UI chrome stays dark regardless of the preset: the theme applies to the
// xterm surfaces only (decision recorded in PROGRESS.md).

const presets = [
  {
    id: 'default',
    name: 'Default (dark)',
    theme: {
      background: '#1e1e1e',
      foreground: '#cccccc',
      cursor: '#ffffff',
      selection: '#ffffff20',
    },
  },
  {
    id: 'light',
    name: 'Light',
    theme: {
      background: '#ffffff',
      foreground: '#1e1e1e',
      cursor: '#000000',
      selection: '#add6ff',
      black: '#000000',
      red: '#cd3131',
      green: '#107c10',
      yellow: '#949800',
      blue: '#0451a5',
      magenta: '#bc05bc',
      cyan: '#0598bc',
      white: '#555555',
    },
  },
  {
    id: 'high-contrast',
    name: 'High contrast',
    theme: {
      background: '#000000',
      foreground: '#ffffff',
      cursor: '#ffff00',
      selection: '#ffffff33',
      black: '#6a737d',
      red: '#ff7b72',
      green: '#57ab5a',
      yellow: '#d29922',
      blue: '#58a6ff',
      magenta: '#bc8cff',
      cyan: '#76e3ea',
      white: '#ffffff',
    },
  },
  {
    id: 'solarized-dark',
    name: 'Solarized dark',
    theme: {
      background: '#002b36',
      foreground: '#93a1a1',
      cursor: '#93a1a1',
      selection: '#586e7566',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5',
      brightBlack: '#002b36',
      brightRed: '#cb4b16',
      brightGreen: '#586e75',
      brightYellow: '#657b83',
      brightBlue: '#839496',
      brightMagenta: '#6c71c4',
      brightCyan: '#93a1a1',
      brightWhite: '#fdf6e3',
    },
  },
];

export const TERMINAL_THEMES = presets;

export const DEFAULT_THEME_ID = 'default';

/** The preset for `id`, or the default when the id is unknown. */
export function getTheme(id) {
  return presets.find((p) => p.id === id) ?? presets[0];
}