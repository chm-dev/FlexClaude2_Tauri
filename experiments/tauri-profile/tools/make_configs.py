#!/usr/bin/env python3
"""Generate isolated FlexTerm configs + sample editor files for profiling.

Writes into experiments/tauri-profile/configs/:
  cfg-1t-1e.json          minimal default-like layout
  cfg-4t-3e.json          4 terminals, 3 file-backed editors (#47 baseline)
  cfg-4t-3e-1s.json       4 terminals, 3 file-backed editors, 1 spreadsheet
  cfg-8t-3e.json          8 terminals, 3 file-backed editors
  cfg-8t-3e-1s.json       8 terminals, 3 file-backed editors, 1 spreadsheet
  sample-editor-{1,2,3}.js

Each terminal/editor/spreadsheet is its OWN tabset so FlexLayout mounts every
one of them at launch. (flexlayout-react defaults to tabEnableRenderOnDemand=true,
so a tab that was never selected is not mounted, and an unselected terminal has
no PTY / no IPC polling.) The app's global options are copied from App.jsx
DEFAULT_GLOBAL_OPTIONS so the layout loads exactly as the app would save it.
"""
from __future__ import annotations

import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CFG_DIR = ROOT / "configs"
APP_CONFIG_DIR = "com.flexterm.app"
EDITOR_FILES = [CFG_DIR / f"sample-editor-{i}.js" for i in (1, 2, 3)]

GLOBAL_OPTIONS = {
    "tabEnableClose": True,
    "tabEnableRename": True,
    "tabSetEnableClose": False,
    "tabSetEnableDrop": True,
    "tabSetEnableDrag": True,
    "tabSetEnableRename": False,
    "borderEnableDrop": True,
}

EDITOR_LINES = 180


def make_editor_files():
    CFG_DIR.mkdir(parents=True, exist_ok=True)
    for i, path in enumerate(EDITOR_FILES, 1):
        lines = [f"// FlexTerm profiling sample editor file {i} (synthetic, no side effects)"]
        for n in range(EDITOR_LINES):
            lines.append(
                f"export const sample_{i}_{n} = {{ id: {n}, label: 'line {n}', active: {(n % 2) == 0} }};"
            )
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def terminal_tab(n: int) -> dict:
    return {"type": "tab", "name": f"term-{n}", "component": "terminal", "id": f"terminal-{n}"}


def editor_tab(n: int) -> dict:
    return {
        "type": "tab",
        "name": f"sample-editor-{n}.js",
        "component": "editor",
        "id": f"editor-{n}",
        "config": {"filePath": str(EDITOR_FILES[n - 1])},
    }


def sheet_tab(n: int) -> dict:
    return {
        "type": "tab",
        "name": f"Sheet{n}",
        "component": "spreadsheet",
        "id": f"spreadsheet-{n}",
        "config": {
            "spreadsheetData": [
                {
                    "name": "Sheet1",
                    "data": [
                        [{"v": "id", "m": "id"}, {"v": "value", "m": "value"}],
                        [{"v": 1, "m": "1"}, {"v": "alpha", "m": "alpha"}],
                        [{"v": 2, "m": "2"}, {"v": "beta", "m": "beta"}],
                    ],
                }
            ]
        },
    }


def tabset(tab: dict, weight: float) -> dict:
    return {"type": "tabset", "weight": weight, "children": [tab]}


def column(children: list, weight: float) -> dict:
    return {"type": "column", "weight": weight, "children": children}


def layout_json(n_terms: int, n_editors: int, n_sheets: int = 0) -> dict:
    # Terminals: two columns, split evenly (for n_terms<=2 one column per terminal).
    if n_terms <= 2:
        left_cols = [column([tabset(terminal_tab(i + 1), 50) for i in range(n_terms)], 50)]
        if n_terms == 1:
            left_cols = [column([tabset(terminal_tab(1), 100)], 50)]
    else:
        per_col = n_terms // 2
        left_cols = [
            column([tabset(terminal_tab(i + 1), 100 / per_col) for i in range(per_col)], 35),
            column(
                [tabset(terminal_tab(per_col + i + 1), 100 / (n_terms - per_col)) for i in range(n_terms - per_col)],
                35,
            ),
        ]
    right_tabs = [editor_tab(i + 1) for i in range(n_editors)] + [
        sheet_tab(i + 1) for i in range(n_sheets)
    ]
    right = column([tabset(t, 100 / len(right_tabs)) for t in right_tabs], 30)
    return {
        "global": dict(GLOBAL_OPTIONS),
        "borders": [],
        "layout": {"type": "row", "weight": 100, "children": left_cols + [right]},
    }


def config(path: pathlib.Path, layout: dict):
    doc = {
        "layout": layout,
        "bounds": {"x": 0, "y": 0, "width": 2560, "height": 720, "scaleFactor": 1},
    }
    path.write_text(json.dumps(doc, indent=1), encoding="utf-8")


def main():
    make_editor_files()
    specs = {
        "cfg-1t-1e.json": (1, 1, 0),
        "cfg-4t-3e.json": (4, 3, 0),
        "cfg-4t-3e-1s.json": (4, 3, 1),
        "cfg-8t-3e.json": (8, 3, 0),
        "cfg-8t-3e-1s.json": (8, 3, 1),
    }
    for name, (t, e, s) in specs.items():
        config(CFG_DIR / name, layout_json(t, e, s))
        print(f"wrote {CFG_DIR / name}")
    print(f"editor files: {[str(p) for p in EDITOR_FILES]}")


if __name__ == "__main__":
    main()
