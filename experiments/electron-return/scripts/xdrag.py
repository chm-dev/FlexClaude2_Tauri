#!/usr/bin/env python3
"""X11 drag driver with drag-begin evidence.

Drives a real press-move-release with XTest (same primitive xdotool uses) and
polls the XdndSelection owner every 20 ms: a non-zero owner during the drag
is evidence that the SOURCE app actually initiated an XDND drag (we also
resolve the owner's WM_CLASS). This separates "automation failed to start a
drag" (invalid trial) from "Electron failed to accept the drop".

usage: xdrag.py start_x start_y end_x end_y [--hold-ms N] [--steps N] [--json]
Prints JSON: {"drag_started": bool, "owner_class": str|null, "timeline": [...]}
"""
import sys, time, json
from Xlib import X, XK, display, error
from Xlib.ext import xtest

args = [a for a in sys.argv[1:] if not a.startswith('--')]
opts = {a.split('=')[0]: a.split('=')[1] for a in sys.argv[1:] if a.startswith('--') and '=' in a}
sx, sy, ex, ey = map(int, args[:4])
hold_ms = int(opts.get('--hold-ms', 120))
steps = int(opts.get('--steps', 24))
d = display.Display()
root = d.screen().root
atom = d.intern_atom('XdndSelection')

def owner_class():
    try:
        o = d.get_selection_owner(atom)
        if o is None or o == 0:
            return None
        w = d.create_resource_object('window', o)
        try:
            cls = w.get_wm_class()
            if cls:
                return cls[0] or cls[1]
        except Exception:
            pass
        try:
            name = w.get_wm_name()
            return str(name) if name else '(owner)'
        except Exception:
            return '(owner)'
    except Exception as e:
        return f'err:{e}'

tl = []
started = False
owner_at_start = None

def move(x, y):
    xtest.fake_input(d, X.MotionNotify, x=int(x), y=int(y))
    d.sync()

move(sx, sy); time.sleep(0.25)
xtest.fake_input(d, X.ButtonPress, 1); d.sync(); time.sleep(hold_ms / 1000.0)
# first small move, then poll
n = 10
for i in range(1, n + 1):
    x = sx + (ex - sx) * i / n
    y = sy + (ey - sy) * i / n
    move(x, y); time.sleep(0.03)
    c = owner_class()
    if c and not started:
        started = True
        owner_at_start = c
        tl.append({'event': 'xdnd_owner_seen', 'class': c, 'x': int(x), 'y': int(y), 't': round(time.time(), 3)})
time.sleep(0.05)
for i in range(n + 1, steps + 1):
    x = sx + (ex - sx) * i / steps
    y = sy + (ey - sy) * i / steps
    move(x, y); time.sleep(0.03)
    c = owner_class()
    if c and not started:
        started = True
        owner_at_start = c
        tl.append({'event': 'xdnd_owner_seen', 'class': c, 'x': int(x), 'y': int(y), 't': round(time.time(), 3)})
move(ex, ey)
# settle over target, polling
for _ in range(25):
    time.sleep(0.04)
    c = owner_class()
    if c and not started:
        started = True
        owner_at_start = c
        tl.append({'event': 'xdnd_owner_seen', 'class': c, 'x': ex, 'y': ey, 't': round(time.time(), 3)})
xtest.fake_input(d, X.ButtonRelease, 1); d.sync()
time.sleep(0.15)
tl.append({'event': 'released', 't': round(time.time(), 3)})
print(json.dumps({'drag_started': started, 'owner_class': owner_at_start, 'timeline': tl}))
