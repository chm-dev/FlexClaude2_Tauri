#!/usr/bin/env python3
"""Send a typed-echo command to terminal-1 via the Tauri page (IPC proof)."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tauri-profile', 'tools'))
from wk_inspector import Inspector
ins = Inspector(os.environ.get('WK_ADDR', '127.0.0.1:2999'))
path = sys.argv[1]
cmd = "printf 'INSPECTOR_ECHO_OK\\n' > %s\r" % path
expr = "window.electronAPI.writeTerminal('terminal-1', %s).then(r=>JSON.stringify(r))" % json.dumps(cmd)
r = ins.evaluate(expr, timeout=20)
print(json.dumps(r.get('result', {}).get('result', {})))
