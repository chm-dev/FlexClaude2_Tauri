#!/usr/bin/env python3
"""Attach to a running FlexTerm release build and measure one profile session.

The app must already be running with WEBKIT_INSPECTOR_SERVER set (the caller
launches it with an isolated config dir). This script does NOT launch or quit
the app. It:

  1. waits for the page and verifies the expected component counts;
  2. installs the IPC probe on window.__TAURI_INTERNALS__.invoke;
  3. per phase: samples rAF frame intervals in-page, samples CPU/RSS of the
     app process tree from /proc, snapshots the IPC command counts, optionally
     drives PTY output or real keyboard typing, and takes a window screenshot;
  4. writes <outdir>/summary.json + per-phase raw JSON.

Phases (comma separated): idle:<sec>,output:<sec>,typing:<sec>
"""
from __future__ import annotations

import argparse
import json
import pathlib
import shutil
import subprocess
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wk_inspector import Inspector  # noqa: E402

JS_DIR = HERE / "js"


def js(name: str) -> str:
    return (JS_DIR / name).read_text(encoding="utf-8")


def eval_js(ins: Inspector, name: str, timeout: float = 30.0):
    reply = ins.evaluate(js(name), timeout=timeout)
    result = reply.get("result", {})
    if result.get("wasThrown"):
        raise RuntimeError(f"{name} threw: {json.dumps(result)[:500]}")
    return result.get("result", {}).get("value", result)


def eval_expr(ins: Inspector, expr: str, timeout: float = 30.0):
    reply = ins.evaluate(expr, timeout=timeout)
    result = reply.get("result", {})
    if result.get("wasThrown"):
        return {"_threw": result.get("result", {}).get("description", "threw")}
    return result.get("result", {}).get("value", result)


def sleep_until(deadline: float):
    while time.time() < deadline:
        time.sleep(min(0.25, max(0.0, deadline - time.time())))


def find_window(pid: int, timeout: float = 15.0) -> dict | None:
    """Find the app's main window by PID (never by title) and its geometry."""
    deadline = time.time() + timeout
    best = None
    while time.time() < deadline:
        try:
            out = subprocess.check_output(["xdotool", "search", "--pid", str(pid)], text=True).split()
        except subprocess.CalledProcessError:
            out = []
        for wid in out:
            try:
                geo = subprocess.check_output(
                    ["xdotool", "getwindowgeometry", "--shell", wid], text=True
                )
            except subprocess.CalledProcessError:
                continue
            vals = dict(line.split("=", 1) for line in geo.strip().splitlines() if "=" in line)
            try:
                w = int(vals.get("WIDTH", 0))
                h = int(vals.get("HEIGHT", 0))
            except ValueError:
                continue
            if w >= 800 and h >= 300:
                # the app also owns small helper windows (10x10, 1x1): pick
                # the largest real window, never by title
                if best is None or w * h > best["width"] * best["height"]:
                    best = {
                        "id": wid,
                        "x": int(vals.get("X", 0)),
                        "y": int(vals.get("Y", 0)),
                        "width": w,
                        "height": h,
                    }
        if best is not None:
            return best
        time.sleep(0.5)
    return None


def screenshot(wid: str, out: pathlib.Path, windowed: bool = True) -> bool:
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["import", "-window", wid if windowed else "root", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r.returncode == 0 and out.exists()


def snapshot_page(ins: Inspector, out: pathlib.Path, width: int, height: int) -> bool:
    """Capture the page content through the WebKit inspector (Page.snapshotRect).

    The X11 compositor path (ImageMagick import) cannot capture WebKitGTK's GL
    surface reliably here; the inspector snapshot is the web page's own paint,
    which is also what Electron's CDP Page.captureScreenshot gives the lab, so
    the two are like-for-like for #48.
    """
    out.parent.mkdir(parents=True, exist_ok=True)
    ins.inner_id += 1
    rid = ins.inner_id
    ins.send_page({"id": rid, "method": "Page.snapshotRect",
                   "params": {"x": 0, "y": 0, "width": width, "height": height,
                              "coordinateSystem": "Viewport"}})
    deadline = time.time() + 20
    while time.time() < deadline:
        m = ins.recv_page(timeout=0.5)
        if m is not None and m.get("id") == rid:
            data = (m.get("result") or {}).get("dataURL")
            if data and "," in data:
                import base64
                out.write_bytes(base64.b64decode(data.split(",", 1)[1]))
                return True
            return False
    return False


def activate_first_terminal(ins: Inspector) -> dict:
    """Select/focus terminal-1 with a DOM mousedown on its tab button.

    FlexLayout's active tabset is only set by user interaction; a freshly
    restored layout has no active tabset until a tab is clicked, so StatusBar
    polls no cwd at all. Dispatching the same mousedown a click would send
    makes the measurement match a user who has clicked into a terminal.
    """
    expr = """(() => {
      const b = Array.from(document.querySelectorAll('.flexlayout__tab_button'))
        .find(e => (e.textContent || '').startsWith('Terminal'));
      if (!b) return { ok: false };
      const r = b.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, button: 0, buttons: 1,
                     clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      b.dispatchEvent(new MouseEvent('mousedown', init));
      b.dispatchEvent(new MouseEvent('mouseup', init));
      b.dispatchEvent(new MouseEvent('click', init));
      return { ok: true, text: b.textContent };
    })()"""
    reply = ins.evaluate(expr)
    return (reply.get("result") or {}).get("result", {}).get("value", {})


def xdotool(*args, check=False):
    return subprocess.run(["xdotool", *args], capture_output=True, text=True, check=check)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", type=int, required=True)
    ap.add_argument("--addr", default="127.0.0.1:2999")
    ap.add_argument("--outdir", required=True)
    ap.add_argument("--phases", default="idle:20,output:20,typing:15")
    ap.add_argument("--terminals", type=int, default=4)
    ap.add_argument("--editors", type=int, default=3)
    ap.add_argument("--sheets", type=int, default=1)
    ap.add_argument("--populate-timeout", type=float, default=90.0)
    ap.add_argument("--skip-populated-wait", action="store_true")
    ap.add_argument("--typing-target", type=int, default=1, help="terminal-N to type into")
    ap.add_argument("--output-seconds", type=float, default=None,
                    help="how long each output burst command should run (default phase length)")
    args = ap.parse_args()

    outdir = pathlib.Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    phases = []
    for part in args.phases.split(","):
        name, secs = part.split(":")
        phases.append((name.strip(), float(secs)))

    ins = Inspector(args.addr, verbose=False)
    print(f"connected; targets={ins.targets}", flush=True)

    # 1. wait for the page to be populated
    state = None
    deadline = time.time() + args.populate_timeout
    while time.time() < deadline:
        try:
            state = eval_js(ins, "app_state.js")
        except Exception as e:  # noqa: BLE001
            print("state probe failed:", e, flush=True)
            time.sleep(1)
            continue
        d = state.get("dom", {})
        ok = (
            d.get("xterm") == args.terminals
            and d.get("monaco") == args.editors
            and d.get("fortune") == args.sheets
            and d.get("statusBar", 0) >= 1
        )
        print(
            f"waiting: xterm={d.get('xterm')} monaco={d.get('monaco')} fortune={d.get('fortune')} "
            f"statusBar={d.get('statusBar')} -> ok={ok}",
            flush=True,
        )
        if ok or args.skip_populated_wait:
            break
        time.sleep(1.5)
    else:
        print("WARNING: layout did not reach expected component counts; continuing with what is there",
              file=sys.stderr)
    (outdir / "app-state.json").write_text(json.dumps(state, indent=1))

    win = find_window(args.pid)
    print(f"window: {win}", flush=True)
    (outdir / "window.json").write_text(json.dumps(win, indent=1))

    install = eval_js(ins, "install_ipc.js")
    print("ipc probe:", install, flush=True)
    if not install.get("ok"):
        print("ERROR: IPC probe could not install", file=sys.stderr)
        return 2
    act = activate_first_terminal(ins)
    print("activate first terminal:", act, flush=True)
    time.sleep(1.0)

    summary = {
        "pid": args.pid,
        "addr": args.addr,
        "started": time.time(),
        "window": win,
        "app_state": state,
        "terminal_count_expected": args.terminals,
        "editor_count_expected": args.editors,
        "sheet_count_expected": args.sheets,
        "phases": [],
    }

    for phase, seconds in phases:
        print(f"=== phase {phase} ({seconds}s)", flush=True)
        ipc0 = eval_js(ins, "ipc_snapshot.js")
        eval_js(ins, "start_raf.js")
        # Shared workload (same as electron-lab for #45/#48/#52 parity):
        # `yes flexterm-study-line | head -n 200000` in every terminal via
        # writeTerminal (~4.6 MB of PTY output per terminal, bounded).
        if "output" in phase or "active" in phase:
            for n in range(1, args.terminals + 1):
                cmd = "yes flexterm-study-line | head -n 200000\r"
                eval_expr(
                    ins,
                    "window.electronAPI.writeTerminal('terminal-%d', %s)" % (n, json.dumps(cmd)),
                )
            print("shared output bursts sent to terminals", flush=True)
        typing_proc = None
        if ("typing" in phase or "active" in phase) and win:
            # focus the app window, click into the chosen terminal, then type
            xdotool("windowraise", win["id"])
            xdotool("windowactivate", "--sync", win["id"])
            cx = win["x"] + min(win["width"] // 3, 320)
            cy = win["y"] + min(win["height"] // 3, 180)
            xdotool("mousemove", "--sync", str(cx), str(cy))
            xdotool("click", "1")
            time.sleep(0.4)
            text = "The quick brown fox jumps over the lazy dog 0123456789 typing probe. " * 2
            n_reps = max(1, int(seconds / 2.0))
            shell_cmd = " ; ".join(
                ["xdotool type --delay 18 " + json.dumps(text) for _ in range(n_reps)]
            )
            typing_proc = subprocess.Popen(["bash", "-c", shell_cmd])
            print("typing started via xdotool", flush=True)

        cpu_out = outdir / f"cpu-{phase}.json"
        cpu = subprocess.Popen(
            [
                sys.executable, str(HERE / "sample_cpu.py"),
                "--root-pid", str(args.pid),
                "--duration", str(seconds + 0.6),
                "--interval", "1.0",
                "--out", str(cpu_out),
                "--label", f"{outdir.name}/{phase}",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )

        started = time.time()
        sleep_until(started + seconds)
        if typing_proc is not None:
            try:
                typing_proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                typing_proc.kill()

        raf = eval_js(ins, "stop_raf.js")
        ipc1 = eval_js(ins, "ipc_snapshot.js")
        try:
            cpu.wait(timeout=seconds + 15)
        except subprocess.TimeoutExpired:
            cpu.kill()
        cpu_doc = json.loads(cpu_out.read_text()) if cpu_out.exists() else None

        delta = {}
        for k, v in (ipc1.get("counts") or {}).items():
            diff = v - (ipc0.get("counts") or {}).get(k, 0)
            if diff:
                delta[k] = diff
        time_delta = {}
        for k, v in (ipc1.get("timeMs") or {}).items():
            diff = v - (ipc0.get("timeMs") or {}).get(k, 0)
            if k in delta and delta[k] > 0:
                time_delta[k] = round(diff / delta[k], 3)
        actual_seconds = time.time() - started
        raf_span = 0.0
        if isinstance(raf, dict) and raf.get("stats"):
            raf_span = (raf["stats"].get("spanMs") or 0) / 1000.0
        # IPC counters are read just before start_raf and just after stop_raf;
        # the rAF span is the honest denominator for the rate (the CPU sampler
        # and typing wait can extend the wall clock after the rAF stop).
        rate_seconds = raf_span if raf_span > 0 else actual_seconds
        phase_doc = {
            "phase": phase,
            "requested_seconds": seconds,
            "actual_seconds": round(actual_seconds, 2),
            "rate_seconds": round(rate_seconds, 2),
            "raf": raf.get("stats") if isinstance(raf, dict) else raf,
            "ipc_delta": delta,
            "ipc_total_delta": ipc1.get("total", 0) - ipc0.get("total", 0),
            "ipc_per_min": {
                k: round(v / rate_seconds * 60, 2) for k, v in delta.items()
            },
            "ipc_avg_ms": time_delta,
            "ipc_max_ms_delta": {
                k: round(v - (ipc0.get("maxMs") or {}).get(k, 0), 3)
                for k, v in (ipc1.get("maxMs") or {}).items() if k in delta
            },
            "ipc_total_per_min": round(
                (ipc1.get("total", 0) - ipc0.get("total", 0)) / rate_seconds * 60, 2
            ),
            "cpu": cpu_doc,
            "ipc_counts_cumulative": ipc1.get("counts"),
        }
        summary["phases"].append(phase_doc)
        print(json.dumps({k: phase_doc[k] for k in ("phase", "actual_seconds", "ipc_delta",
                                                    "ipc_total_per_min", "raf")}, indent=1), flush=True)
        print("cpu summary:", (cpu_doc or {}).get("summary_cpu_pct_of_one_core"), flush=True)

        if win:
            shot = outdir / f"shot-{phase}.png"
            ok = snapshot_page(ins, shot, win["width"], win["height"])
            print(f"page snapshot {shot} ok={ok}", flush=True)
            # X11 window grab too, for the record (may be blank on GL surfaces)
            screenshot(win["id"], outdir / f"shot-{phase}-x11.png")
            if phase == "typing":
                screenshot("", outdir / f"shot-{phase}-root.png", windowed=False)

        # settle between phases so a still-running output burst cannot leak in
        time.sleep(1.2)

    summary["finished"] = time.time()
    (outdir / "summary.json").write_text(json.dumps(summary, indent=1))
    print(f"wrote {outdir / 'summary.json'}", flush=True)
    ins.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
