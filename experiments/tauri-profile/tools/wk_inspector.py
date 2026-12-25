#!/usr/bin/env python3
"""Minimal WebKitGTK Remote Inspector client (JS eval only).

WebKitGTK does NOT speak CDP. `WEBKIT_INSPECTOR_SERVER=host:port` exposes a
GLib `SocketConnection` server: a 4-byte big-endian body size, one flags byte
(bit 0 = little-endian payload), a NUL-terminated message name and a GVariant
body. The inspector-protocol JSON frame travels inside the SendMessageToBackend
/ SendMessageToFrontend GVariants.

Protocol notes adapted from jaxmatrix/mjx-webkit-debugger (docs/PROTOCOL-NOTES.md
and scripts/inspector-handshake.py, verified against WebKitGTK 2.52.3):

  client -> server  SetupInspectorClient (ay)  SHA-1 hex of InspectorBackendCommands.js
  server -> client  DidSetupInspectorClient (ay)
  server -> client  SetTargetList (ta(tsssb))
  client -> server  Setup (tt)  connectionID targetID
  client -> server  SendMessageToBackend (tts)  connectionID targetID <json>
  server -> client  SendMessageToFrontend (tts) connectionID targetID <json>
  client -> server  FrontendDidClose (tt)

Only what this repo's profiling needs: list targets and evaluate JavaScript in
a page. The debuggee must have WebKitSettings:enable-developer-extras set
(FlexTerm's Tauri build enables the `devtools` feature, so it does).

Usage:
  wk_inspector.py list [--addr 127.0.0.1:2999]
  wk_inspector.py eval [--addr ...] --expr-file FILE [--timeout 30] [--target-index 0]
                       [--raw]
  wk_inspector.py eval [--addr ...] --expr 'JS'

`eval` prints the WebKit Runtime.evaluate result as JSON. `--raw` prints the
whole protocol reply instead (for debugging handshake/domain issues).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import socket
import struct
import subprocess
import sys
import time
from ctypes import (
    CDLL,
    POINTER,
    c_char,
    c_char_p,
    c_int,
    c_size_t,
    c_uint64,
    c_void_p,
    create_string_buffer,
    memmove,
)

import gi

gi.require_version("GLib", "2.0")
from gi.repository import GLib  # noqa: E402

BYTE_ORDER_LITTLE_ENDIAN = 1 << 0
BACKEND_COMMANDS_PATH = "/org/webkit/inspector/UserInterface/Protocol/InspectorBackendCommands.js"
WEBKIT_LIB_CANDIDATES = [
    "/usr/lib/x86_64-linux-gnu/libwebkit2gtk-4.1.so.0",
    "/usr/lib/x86_64-linux-gnu/libwebkitgtk-6.0.so.4",
]


class GVariant:
    """ctypes GVariant parser (building is done with PyGObject below)."""

    def __init__(self):
        self.lib = CDLL("libglib-2.0.so.0")
        L = self.lib
        L.g_variant_new_from_data.restype = c_void_p
        L.g_variant_new_from_data.argtypes = [
            c_char_p, c_void_p, c_size_t, c_int, c_void_p, c_void_p,
        ]
        L.g_variant_ref_sink.restype = c_void_p
        L.g_variant_ref_sink.argtypes = [c_void_p]
        L.g_variant_unref.argtypes = [c_void_p]
        L.g_variant_n_children.restype = c_size_t
        L.g_variant_n_children.argtypes = [c_void_p]
        L.g_variant_get_child_value.restype = c_void_p
        L.g_variant_get_child_value.argtypes = [c_void_p, c_size_t]
        L.g_variant_get_uint64.restype = c_uint64
        L.g_variant_get_uint64.argtypes = [c_void_p]
        L.g_variant_get_string.restype = c_char_p
        L.g_variant_get_string.argtypes = [c_void_p, POINTER(c_size_t)]
        L.g_variant_get_boolean.restype = c_int
        L.g_variant_get_boolean.argtypes = [c_void_p]

    def parse(self, type_string: bytes, payload: bytes):
        holder = create_string_buffer(payload)
        v = self.lib.g_variant_new_from_data(type_string, holder, len(payload), 0, None, None)
        if not v:
            raise RuntimeError(f"GVariant parse failed for {type_string!r}")
        v = c_void_p(self.lib.g_variant_ref_sink(c_void_p(v)))
        return v, holder

    def child(self, v, i):
        return c_void_p(self.lib.g_variant_get_child_value(v, i))

    def uint64(self, v) -> int:
        return int(self.lib.g_variant_get_uint64(v))

    def string(self, v) -> bytes:
        return self.lib.g_variant_get_string(v, None) or b""

    def boolean(self, v) -> bool:
        return bool(self.lib.g_variant_get_boolean(v))

    def unref(self, v):
        if v:
            self.lib.g_variant_unref(v)


def build_bytes(type_string: str, value) -> bytes:
    """Serialize a Python tuple to GVariant wire bytes via PyGObject."""
    v = GLib.Variant(type_string, value)
    return bytes(v.get_data_as_bytes().get_data())


def extract_digest(webkit_lib: str | None = None) -> bytes:
    lib = webkit_lib
    if not lib:
        for candidate in WEBKIT_LIB_CANDIDATES:
            try:
                subprocess.check_output(["gresource", "list", candidate], stderr=subprocess.DEVNULL)
                lib = candidate
                break
            except Exception:
                continue
    if not lib:
        raise RuntimeError("no libwebkit2gtk found for InspectorBackendCommands.js")
    out = subprocess.check_output(["gresource", "extract", lib, BACKEND_COMMANDS_PATH])
    return hashlib.sha1(out).hexdigest().encode("ascii")


def encode_message(name: bytes, payload: bytes) -> bytes:
    body = name + b"\0" + payload
    return struct.pack("!I", len(body)) + bytes([BYTE_ORDER_LITTLE_ENDIAN]) + body


class Inspector:
    def __init__(self, address: str, timeout: float = 10.0, verbose: bool = False):
        self.host, port_s = address.rsplit(":", 1)
        self.port = int(port_s)
        self.verbose = verbose
        self.gv = GVariant()
        self.sock = socket.create_connection((self.host, self.port), timeout=timeout)
        self.sock.settimeout(0.5)
        self.buf = bytearray()
        self.connection_id = None
        self.target_id = None
        self.next_id = 1
        self.pending = {}  # id -> (method, resolve?) not used; simple sync wait
        self._handshake()

    # -- framing ---------------------------------------------------------
    def _send(self, name: bytes, payload: bytes):
        self.sock.sendall(encode_message(name, payload))

    def _read_frames(self):
        frames = []
        while True:
            if len(self.buf) < 4:
                break
            (size,) = struct.unpack("!I", self.buf[:4])
            if size < 2 or size > 128 * 1024 * 1024:
                raise RuntimeError(f"implausible inspector frame size {size}")
            total = 4 + 1 + size
            if len(self.buf) < total:
                break
            flags = self.buf[4]
            body = bytes(self.buf[5:total])
            del self.buf[:total]
            if not (flags & BYTE_ORDER_LITTLE_ENDIAN):
                raise RuntimeError("big-endian inspector frame not supported")
            nul = body.find(b"\0")
            if nul < 0:
                raise RuntimeError("frame name missing NUL")
            frames.append((body[:nul], body[nul + 1:]))
        return frames

    def _pump(self, timeout: float):
        """Yield (name, payload) frames for up to `timeout` seconds."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                chunk = self.sock.recv(65536)
                if not chunk:
                    raise EOFError("inspector server closed the connection")
                self.buf.extend(chunk)
            except socket.timeout:
                pass
            for name, payload in self._read_frames():
                if self.verbose:
                    print(f"[frame] {name.decode()} ({len(payload)} B)", file=sys.stderr)
                yield name, payload

    def _handshake(self):
        digest = extract_digest()
        payload = build_bytes("(ay)", (digest,))
        self._send(b"SetupInspectorClient", payload)
        targets = []
        got_targets = False
        for name, payload in self._pump(15.0):
            if name == b"DidSetupInspectorClient":
                self.gv.parse(b"(ay)", payload)  # validate
                continue
            if name == b"SetTargetList":
                targets = self._parse_targets(payload)
                got_targets = True
                if targets:
                    break
        if not got_targets:
            raise RuntimeError(
                "no SetTargetList: inspector handshake failed (wrong protocol or no page)"
            )
        if not targets:
            raise RuntimeError(
                "SetTargetList empty: developer extras must be enabled and a page must be loaded"
            )
        # prefer a WebPage target
        page = next((t for t in targets if t["type"] == "WebPage"), targets[0])
        self.connection_id = page["connectionID"]
        self.target_id = page["targetID"]
        self.targets = targets
        self.page_target = None
        self.frame_target = None
        self.outer_id = 1000
        self.inner_id = 0
        self._send(b"Setup", build_bytes("(tt)", (self.connection_id, self.target_id)))
        # WebKitGTK 2.52 multiplexes the page behind Target.targetCreated:
        # the WebPage target itself only exposes Browser + Target; the "page"
        # and "frame" targets carry Runtime/Console/Page/Debugger.
        deadline = time.time() + 5.0
        while time.time() < deadline and not (self.page_target and self.frame_target):
            msg = self.recv_proto(timeout=0.5)
            if msg is None:
                continue
            self._note_target(msg)

    def _note_target(self, msg: dict):
        if msg.get("method") != "Target.targetCreated":
            return
        info = (msg.get("params") or {}).get("targetInfo") or {}
        if info.get("type") == "page":
            self.page_target = info.get("targetId")
        elif info.get("type") == "frame" and not self.frame_target:
            self.frame_target = info.get("targetId")

    def _parse_targets(self, payload: bytes):
        gv = self.gv
        v, holder = gv.parse(b"(ta(tsssb))", payload)
        conn_v = gv.child(v, 0)
        arr_v = gv.child(v, 1)
        connection_id = gv.uint64(conn_v)
        count = int(gv.lib.g_variant_n_children(arr_v))
        out = []
        for i in range(count):
            entry = gv.child(arr_v, i)
            c = [gv.child(entry, j) for j in range(5)]
            out.append(
                {
                    "connectionID": connection_id,
                    "targetID": gv.uint64(c[0]),
                    "type": gv.string(c[1]).decode(),
                    "name": gv.string(c[2]).decode(),
                    "url": gv.string(c[3]).decode(),
                    "local": gv.boolean(c[4]),
                }
            )
            for x in c:
                gv.unref(x)
            gv.unref(entry)
        gv.unref(conn_v)
        gv.unref(arr_v)
        gv.unref(v)
        del holder
        return out

    # -- protocol --------------------------------------------------------
    def send_proto(self, obj: dict):
        self._send(
            b"SendMessageToBackend",
            build_bytes("(tts)", (self.connection_id, self.target_id, json.dumps(obj))),
        )

    def recv_proto(self, timeout: float = 10.0):
        """Return the next protocol JSON object from the page, or None."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            for name, payload in self._pump(min(0.5, max(0.01, deadline - time.time()))):
                if name != b"SendMessageToFrontend":
                    continue
                gv = self.gv
                v, holder = gv.parse(b"(tts)", payload)
                c0 = gv.child(v, 0)
                c1 = gv.child(v, 1)
                c2 = gv.child(v, 2)
                conn = gv.uint64(c0)
                target = gv.uint64(c1)
                text = gv.string(c2)
                for x in (c0, c1, c2):
                    gv.unref(x)
                gv.unref(v)
                del holder
                if conn != self.connection_id or target != self.target_id:
                    continue
                try:
                    return json.loads(text)
                except Exception:
                    return {"_unparsed": text.decode(errors="replace")}
        return None

    def _page_target(self):
        return self.page_target or self.frame_target

    def send_page(self, obj: dict):
        """Send an inspector-protocol object to the page target (Target relay)."""
        target = self._page_target()
        if not target:
            raise RuntimeError("no page/frame target discovered")
        self.outer_id += 1
        self._send(
            b"SendMessageToBackend",
            build_bytes(
                "(tts)",
                (
                    self.connection_id,
                    self.target_id,
                    json.dumps(
                        {
                            "id": self.outer_id,
                            "method": "Target.sendMessageToTarget",
                            "params": {"targetId": target, "message": json.dumps(obj)},
                        }
                    ),
                ),
            ),
        )

    def recv_page(self, timeout: float = 10.0):
        """Return the next page-target protocol object, or None."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            msg = self.recv_proto(timeout=max(0.05, min(0.5, deadline - time.time())))
            if msg is None:
                continue
            if msg.get("method") == "Target.dispatchMessageFromTarget":
                inner = (msg.get("params") or {}).get("message")
                try:
                    return json.loads(inner)
                except Exception:
                    return {"_unparsed": inner}
            if msg.get("method") == "Target.targetCreated":
                self._note_target(msg)
                continue
            # A direct reply (e.g. the Target relay rejecting the request)
            return msg
        return None

    def evaluate(self, expression: str, await_promise: bool = True, timeout: float = 30.0):
        self.inner_id += 1
        rid = self.inner_id
        self.send_page(
            {
                "id": rid,
                "method": "Runtime.evaluate",
                "params": {
                    "expression": expression,
                    "objectGroup": "flexterm-profile",
                    "returnByValue": True,
                    "generatePreview": False,
                    "doNotPauseOnExceptionsAndMuteConsole": False,
                    "awaitPromise": await_promise,
                },
            }
        )
        deadline = time.time() + timeout
        while time.time() < deadline:
            msg = self.recv_page(timeout=max(0.1, deadline - time.time()))
            if msg is None:
                break
            if msg.get("id") == rid:
                return msg
        raise TimeoutError(f"no reply to Runtime.evaluate id={rid} in {timeout}s")

    def close(self):
        try:
            self._send(b"FrontendDidClose", build_bytes("(tt)", (self.connection_id, self.target_id)))
        except Exception:
            pass
        try:
            self.sock.close()
        except Exception:
            pass


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["list", "eval"])
    ap.add_argument("--addr", default="127.0.0.1:2999")
    ap.add_argument("--expr", default=None)
    ap.add_argument("--expr-file", default=None)
    ap.add_argument("--timeout", type=float, default=30.0)
    ap.add_argument("--raw", action="store_true")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    ins = Inspector(args.addr, verbose=args.verbose)
    try:
        if args.command == "list":
            print(json.dumps(ins.targets, indent=2))
            return 0
        expr = args.expr
        if args.expr_file:
            with open(args.expr_file, encoding="utf-8") as f:
                expr = f.read()
        if expr is None:
            print("need --expr or --expr-file", file=sys.stderr)
            return 2
        reply = ins.evaluate(expr, timeout=args.timeout)
        print(json.dumps(reply if args.raw else reply.get("result", reply), indent=2))
        return 0
    finally:
        ins.close()


if __name__ == "__main__":
    sys.exit(main())
