#!/usr/bin/env python3
"""Send the shared bounded PTY burst to the given terminal ids via the Tauri page."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tauri-profile', 'tools'))
from wk_inspector import Inspector
ins = Inspector(os.environ.get('WK_ADDR', '127.0.0.1:2999'))
ids = sys.argv[1:]
cmd = 'yes flexterm-study-line | head -n 2000000\r'
out = []
for i in ids:
    expr = "window.electronAPI.writeTerminal(%s, %s).then(r=>JSON.stringify(r))" % (json.dumps(i), json.dumps(cmd))
    r = ins.evaluate(expr, timeout=20)
    out.append([i, r.get('result', {}).get('result', {}).get('value')])
print(json.dumps({'sent': out}))
