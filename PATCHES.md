# Vendored crate patches

`src-tauri/vendor/portable-pty` is a copy of **portable-pty 0.9.0** from crates.io,
wired in with `[patch.crates-io]` in `src-tauri/Cargo.toml`. Everything else is
untouched, so the tree can be re-vendored by copying a fresh 0.9.0 and
re-applying P1 and P2.

Diff against the upstream copy to confirm nothing else drifted:

```powershell
$up = "$env:USERPROFILE\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\portable-pty-0.9.0"
$vd = "C:\dev\AI\FlexClaude2_RUST\src-tauri\vendor\portable-pty"
Get-ChildItem $vd -Recurse -File -Filter *.rs | ForEach-Object {
  $rel = $_.FullName.Substring($vd.Length + 1)
  Compare-Object (Get-Content (Join-Path $up $rel)) (Get-Content $_.FullName) |
    ForEach-Object { "$rel $($_.SideIndicator) $($_.InputObject)" }
}
```

Expected output: the P1 and P2 hunks below and nothing else.

---

## P1 — `PSUEDOCONSOLE_INHERIT_CURSOR` must not be set

**File:** `src/win/psuedocon.rs`, in `PtyPair::openpty`.

ConPTY sets `PSUEDOCONSOLE_INHERIT_CURSOR` when the flag is present, which makes
the pseudo console answer terminal cursor-position reports. ConPTY then emits
`ESC[6n` to the child and **blocks until the application replies**. Nothing in
this app replies (xterm.js does not answer DA/DSR queries from the host), so
`cmd.exe /k` never prints its prompt and the terminal looks dead.

Removed the flag from the `CreatePseudoConsole` call; the constant is kept with
`#[allow(dead_code)]` so the diff stays minimal and the reason is visible.

```diff
-            PSUEDOCONSOLE_INHERIT_CURSOR
-            | PSEUDOCONSOLE_RESIZE_QUIRK
-            | PSEUDOCONSOLE_WIN32_INPUT_MODE,
+            PSEUDOCONSOLE_RESIZE_QUIRK | PSEUDOCONSOLE_WIN32_INPUT_MODE,
```

## P2 — `WinChildKiller::kill` had its success test inverted

**File:** `src/win/mod.rs`, `impl ChildKiller for WinChildKiller`.

`TerminateProcess` returns a **non-zero** value on success and zero on failure,
but the upstream code treated the zero branch as success. Consequence: a
successful kill reported `Err`, and a failed kill reported `Ok` — the exact
opposite of what the caller needs. Since `Terminal::close` relies on
`kill()` as the backup for dropping the ConPTY master, an inverted result would
turn a clean tab close into a reported error.

```diff
-        if res == 0 {
-            Ok(())
-        } else {
+        // P2: TerminateProcess returns non-zero on success; the upstream
+        // branches were inverted (porting plan §2.6).
+        if res != 0 {
+            Ok(())
+        } else {
             Err(Error::from_win32())
         }
```

---

## Known, not patched

`WinChild::do_kill` in `src/win/mod.rs` has the same inverted `TerminateProcess`
check as P2. Its only caller swallows the result with `.ok()`, so the bug is not
observable through the public API, and the porting plan scoped this milestone to
P1/P2 only. Revisit if a caller ever needs `do_kill`'s result.