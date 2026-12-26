# Progress log

Condensed chronological reference for this port, **newest first**: what was
done, key decisions, and outcomes. Consult on demand when you need the why or
the proof — do **not** read this at session start; read `HANDOFF.md` first.

---
## 2026-12-26 (latest) — #23 Linux port + #43 acceptance tests accepted; merged to `main`; board Done

**User accepted the Linux-port handover (#23) and the acceptance checklist
(#43)**, moving both **In Review → Done/closed** on the board. That closes the
last open #23 exit criterion — the Windows build from `feature/linux-port`
(#43 §G). All #23 subtasks are Done (#25–#30, #32–#36, #42).

**Merge.** `feature/linux-port` (code `9a4a5dd` + `bc3af6c`, docs through
`6f269ff`, plus this acceptance commit) merged into `main` and pushed. The
merge touched only `HANDOFF.md` / `PROGRESS.md`; `main`'s single divergent
docs commit (`9f3dd26`, 2026-12-24) carried a stale parallel narrative (repo
rename addendum, #22 GitHub-Pages capture, the old #23-research capture) whose
events are already in git history and on the board, so this branch's continuous
record won the conflict.

**State.** Linux port complete and merged; Windows x64 parity accepted. Next
per the board: **#55** (Tauri perf: push-based cwd + file-mtime tracking, M,
P1) then **#53** (fresh-install defaults, S).

---
## 2026-12-26 (later) — #42 follow-up: DOM dragleave guard; accepted

**The first #42 handover was not enough.** User testing: drops worked only at
random (nearly never right after launch, ~60–70% later), the placement state
vanished after a short hover, and every *successful* drop logged
`TypeError: this._rootElement.removeEventListener` from
`_onDragCancel ← _onDragLeave`. Root cause: WebKitGTK also emits DOM drag
events for an OS file drag. FlexLayout's glass pane still had its HTML5
`dragenter`/`dragover`/`dragleave` listeners, and
`addTabWithDragAndDrop(undefined, …)` never seeds `_dragDepth`: a DOM
`dragleave` on the glass ran `_onDragLeave` → `_onDragCancel` and silently
cancelled the mirrored drag before Tauri's `drag-drop`; when Tauri's drop won
first, the delayed `dragleave` ran after `hideGlass()` cleared `_rootElement`
and threw. Reproduced in Xephyr by dispatching a DOM `dragleave` 300 ms into
the drag: without the guard the drop was lost; diagnostic logs showed a
continuous `_dragDepth = 0`, no Tauri `drag-leave`, and drops landing after
the guard.

**Fix (commit `bc3af6c`).** New `suppressGlassDomDrag(dragDrop)` in
`src/platform/fileDrag.js`: removes FlexLayout's three DOM drag listeners from
the glass for the native mirror and installs a pass-through guard that only
`preventDefault`s dragenter/dragover/drop (no navigation) — it never cancels.
Called from the App `startDrag` adapter right after
`addTabWithDragAndDrop`. Three tests added; `npm test` **384 / 26 files**.

**Acceptance.** User manually tested the clean final build in Xephyr: slow and
fast drops, anywhere in the layout, every time — no timeout, no errors.
`npm run build` OK. Board: **#42 Done/closed**; #23 stays In Review (assigned
chm-dev, all subtasks now Done); #43 In Review — the Windows build from
`feature/linux-port` (§G) is the only remaining #23 exit criterion. Test
Xephyr session stopped afterwards.

---
## 2026-12-26 — #33/#35/#42 fixed; Linux port handed over (In Review)

**All open #23 subtasks completed** on `feature/linux-port`, code commit
`9a4a5dd` (this docs update follows):

- **#33 dropdowns.** `color-scheme: dark` on `:root`, a
  `<meta name="color-scheme" content="dark">`, and global
  `select`/`option`/`optgroup` dark styling. The closed select is now
  dark/readable on WebKitGTK; the open list follows the desktop GTK theme
  (verified dark with `GTK_THEME=Adwaita-dark`, white with dark text on
  the default light theme). No custom dropdown.
- **#35 native spinners.** `FontSizeInput` is now `type="text"` +
  `inputMode="numeric"`; the WebKitGTK number spinners are gone and typed
  entry still parses/clamps on commit.
- **#42 flaky native file drop.** Root causes confirmed: the old
  `handleFileDragEnter` awaited `readTextFile` before starting the mirrored
  FlexLayout drag (fast drops lost); `addTabWithDragAndDrop(undefined)`
  starts at `_startX/_startY = 0` with `_dragging = false` (a drop with no
  threshold-crossing move takes the cancel path); and unguarded
  `_onDragCancel`/`dragleave` dereferenced `_rootElement` after
  `hideGlass()`. New `src/platform/fileDrag.js` controller (+23 tests) and
  thin App.jsx adapters: synchronous drag start on `drag-enter` with a
  language-only optimistic editor state, a parallel validation read, a
  primed drop (threshold-crossing move, exact move, mouseup), guarded
  cancel via public `isActive()`, and per-session phases so late reads never
  touch a newer drag. `content` is deliberately not seeded (the editor's
  mount read owns it). Fixed test count: **381 passed / 26 files**.

**Verification.** `cargo test` 141 passed; `npm test` 381/26; `npm run
build` OK (deb 9.42 MiB, AppImage 91.65 MiB). Live in nested Xephyr/metacity
(release binary, isolated `/tmp` config): Settings closed dropdowns are dark
and readable, the font-size field shows no native spinners, the shell list
is readable (dark when GTK is dark); Nemo→layout file drops succeeded
**9/9** with fast and slow moves, each opening the correct file (plus
earlier single-file runs). Counter-check: `GTK_THEME=Adwaita-dark` made the
popup dark, confirming the popup follows the desktop GTK theme.

**Glimmer run (xhigh, `muse-glimmer-1.5-30b`).** #33 first pass: correct
CSS/`color-scheme` diagnosis and minimal fix, verified by tests/build.
Its follow-up added `window_builder.theme(Some(Dark))` to make the popup
dark; the lead reverted that hunk after a live check showed the popup is
drawn by WebKitWebProcess from the desktop GTK theme — the UI-process
`gtk-application-prefer-dark-theme` did not reach it. #42: deep, correct
root-cause confirmation (all three hypotheses, correcting the optimistic
`content` idea), clean controller + tests, no lead code fixes. #35 was
done by the lead (trivial).

**Board.** #23, #33, #35, #42 **In Review**; #23 assigned `chm-dev`. #43
remains Parked (#43 §G Windows build + user acceptance); #31 (post-v1)
untouched. Remaining before merging to `main`: user acceptance and the
Windows build from `feature/linux-port`. Test processes stopped; only
`/tmp` configs and `/tmp/flexterm-dnd-test` remain (safe to delete).

---
## 2026-12-25 (late) — Finish Linux port first; #55 CWD back to Backlog; new Parked column

User changed course: finish the **Linux port first** (#23 In progress), fix
the remaining minor Linux bugs, and do the CWD/file-mtime performance work
(#55) **after** the port. **#55 is back in Backlog**; **#43 acceptance tests
are temporarily Parked** (Windows build/run remains open under #43). Known
Backlog loose ends: #42 DnD race, #33 Linux dropdowns, #35 native spinners,
#53 fresh-install defaults; the board is authoritative.

Board workflow clarified: **`In review` stays** (handed over, awaiting user
test). **`Parked` is a new separate column** used only for short-term
reordering — not a gate, not a long-term state; return items to
Backlog/In progress when resumed. Docs updated: `AGENTS.md` § Board workflow,
`HANDOFF.md`, `DECISION.md` plan update. #44 remains accepted (stay on Tauri;
research branch unmerged as evidence). No code changed.

---
## 2026-12-25 (late) — #44 accepted; resume Linux port; new perf issue #55

User **accepted the #44 recommendation** (stay on Tauri, no Electron return)
and asked to record it. After the handover they reviewed the GTK 3 WebKitGTK
~60 fps cap (WebKit bugs 199376 / 330539 explain Tauri's 62 fps vs Electron's
144 fps) and Electron's Wayland-native support, and chose not to reopen —
Wayland stays out of scope. `DECISION.md` updated with the acceptance;
**#44 and #45–#52 closed Done**; **#23 and #43 moved In progress** (user will
build Windows from `feature/linux-port` to confirm usable); research branch
`research/electron-return-44` remains **unmerged** as evidence.

Created **#55** (`enhancement`, `linux`; Backlog, Size M, P1): *Tauri perf:
push-based cwd and file-mtime tracking (remove polling IPC)*. Baseline
171–180 req/min idle (cwd 117/min focused terminal only; mtime 54–63/min for
three file-backed editors); design in research branch `47-ipc.md` /
`52-performance.md`; estimate 1.5–2.5 dev-days, target ≥90 % fewer steady-state
requests. Order after Windows check: #55, then #42 DnD race fix.

---
## 2026-12-25 (late) — #44 research decision: NO-GO / stay Tauri; handover docs

**Delivered.** `feature/linux-port` @ `c273890`: `docs/research/electron-return/FINAL_REPORT.md`,
`DECISION.md`, `comments/44.md`; #44 synthesis comment posted
(https://github.com/chm-dev/FlexTerm/issues/44#issuecomment-8077487147); board
#44 + #45–#52 **In review**, #23/#43 Blocked awaiting the decision. Research
branch `research/electron-return-44` @ `dd530c9` (pushed, **UNMERGED**): the
#45–#52 sub-docs + clean-GPU corrections, README, comments and raw evidence
`experiments/electron-return/**`, `experiments/tauri-profile/**`; #45–#52 issue
comments posted. This handover edit is verified/committed by the lead (reference
by name until its hash exists).

**Decision: NO-GO — stay on Tauri (approach 3).** Zero materiality triggers
(performance/rendering, correctness, DnD, IPC, hotkeys/system, memory, bundle);
the effort test also fails: fresh Electron shell **21–30 dev-days** (4–6 wks,
3.5–5k LOC) vs Tauri fix path **≈4–5 dev-days** (#42 DnD ≤2 + IPC push
1.5–2.5 + GPU check) → ~3–4× over the ≤1.5× bar; revive-manyTerm2 **23–32**.
Electron DnD 25/25 valid but Tauri fix ≤2 dev-days; IPC push Tauri 1.5–2.5
dev-days, ≥94 % fewer requests; memory tie-breaker only (README erratum: the
"Tauri >1.5 GiB while Electron <1 GiB" clause is an Electron-*advantage*
condition, not a downside). Plan: (1) user-session GPU-contention check;
(2) #42 DnD race fix; (3) IPC push refactor; (4) fix the stale `docs/linux.md`
shortcut line (fatal only on Windows); then stop perf/rendering work. User
accepts/overrides first; research branch stays unmerged.

**Verification evidence (lead-verified).** PSS recomputed from raw JSONL:
Electron 446.0/475.2 idle, 621.6 active; Tauri 415.8/442.1 idle, 1303.7/1705.2
active; clean-GPU n=1 Electron 438.3/644.6, 466.0/597.8 and Tauri
462.1/1346.6, 503.6/2393.8 (WebKitWebProcess 1859.4 stressed active). DnD
ledger 25 valid/25 success on nested Xephyr + 1/1 host. 8T spawn/exit stdout +
typed-echo + screenshot; hotkey logs (Alt+`, --toggle, --hidden, conflict
WARN+force-visible, height/bounds); clean-GPU frames Tauri 61.98/62.24 fps
p95 17 ms, Electron 144 fps p95 7 ms; Tauri default WebKit env now 62 fps (old
zero-rAF withdrawn); clean Tauri active memory spike reproduces and is larger;
old GPU-loaded collapses/performance numbers withdrawn; a task-id
misattribution (clean-GPU Electron vs Tauri) was corrected.

**Remaining risks / known edges.** Clean-GPU frames are single-run (no
medians); clean memory n=1 vs 3-rep medians; Tauri active typing did not land
(output-only; Electron's did); 2M-line/terminal flood is extreme, window-end
sample, no post-settle; DnD 25 trials on nested Xephyr (+1 host), Windows/
WebView2 untested; Electron unpackaged/no installer; Windows/ConPTY +
packaged/`asarUnpack` + Wayland untested; tray menu not clicked; new-shortcut
map state blocked by the then-stuck pointer grab; decision awaits user
acceptance; research branch unmerged.

**Glimmer performance review + model actions + lead corrections.**
- glimmer (default): #51/#46 — strong primary-source/npm evidence, honest
  uncertainties (node-pty ABI, unmeasured sizes), corrected stale issue counts.
  Mistake: #46 miscounted shim methods as 33 defined/32 used; actual 32/31 —
  lead caught it via parse, sent back, fixed.
- glimmer-xhigh (xhigh): #51 addendum/#42 scoping/#49 threshold — deep code
  reading, flagged the missing 8T log. Mistake: wrote "lead spot-checked 8T"
  without evidence, corrected to pending after lead catch; later verified and
  updated. #42 scope 1.5–2 days conditional, line refs verified.
- Model action / GPU confound: the local Muse-Glimmer 30B llama-server held
  17.7 GiB VRAM during all early measurements and caused GPU-contention
  artifacts (Tauri default zero-rAF/no-paint, Electron shared-layout ~1 Hz
  rAF, old p95 26 ms, …). The user identified it; the lead halted synthesis and
  had DeepSeek agents repeat on a clean GPU after the user unloaded Glimmer
  and said not to use it in the meantime. All confounded findings were
  withdrawn/annotated; Glimmer was not used after the unload.
- Lead corrections: #46 method counts; #51 8T overclaim; clean-GPU corrections
  to 52/48/45 docs; task-11/13 attribution; README memory-threshold erratum
  (memory stays tie-breaker only); independent raw re-checks.

**Cleanup.** Stuck X11 pointer grab from DnD automation cleared; clipboard was
overwritten by the #50 round-trip test (last test value `restored-by-test`; no
user config touched — isolated /tmp configs); experiments only on the research
branch.

---
## 2026-12-25 (later) — Board gate: #44 research In progress, everything else Blocked

User moved all In progress tasks to Blocked and put the Electron
migration research (#44) In progress. Board now: #44 In progress;
#23 and #43 Blocked (plus pre-existing #6, #17 Blocked); everything
else Backlog/Done. **Decision first:** research the Electron-return
go/no-go (#44, sub-issues #45–#51, pick up #46 first) before any
other effort — #42, #33/#35/#34, #53 and the #43 Windows build (§G)
stay parked until the decision lands. HANDOFF updated to match.

---
## 2026-12-25 (later) — #43 clean-machine check: user reports deb + AppImage good

User confirms the `.deb` and AppImage were checked on a clean machine
(§F) and are good. **#43 remaining: Windows build (§G) only.**

---
## 2026-12-25 (later) — fresh-install defaults PASS; default-config change → backlog #53

With all three config dirs absent (old dirs moved aside, migrated
config backed up), the user launched the installed `flexterm`: clean
from defaults (`config: loaded from defaults`, zero migration lines,
`config.json` = bounds only 2560×720). Old dirs restored afterwards;
the fresh config itself awaits the user quitting the instance before
the pre-fresh backup is restored. User flagged the default config
needs a change at some point (minor, not now) — captured as
**#53** (Backlog, `enhancement`); what exactly should change is TBD
by the user when picked up.

---
## 2026-12-25 (later) — #43 §B clean-startup / migration PASS

Lead backed up the live config to
`~/flexterm-backups/com.flexterm.app-cleanstart-20261225-1912/`
(verified identical), snapshotted 444 checksums of the two old
migration-source dirs, removed `~/.config/com.flexterm.app`, and the
user launched the installed `flexterm` from bash. Result: old
last-used layout opened; `app.log` shows `config: migrated previous
Tauri config from …` + `config: migrated terminal history from …`,
`migratedFrom: com.example.flexclaude-terminal`, 6 history files,
old dirs byte-identical (md5 diff clean). **§B: PASS.** Backup kept
for revert; remaining on #43: clean-machine (Ubuntu 24.04/Mint 22.3)
and Windows build (§G) only.

---
## 2026-12-25 (later) — #43 §A deb accepted; #42 investigated, root cause found, fix deferred

User installed the CI `.deb` via apt and confirmed all works
("dpkg -l proves it"); independently verified: `ii flex-term 1.0.0`,
`dpkg -V` clean, all files present, installed binary caps at
`GLIBC_2.39`, instance running. **§A deb: PASS.** Remaining on #43:
AppImage live launch, clean-machine (Ubuntu 24.04/Mint 22.3 — no
container runtime on this host), Windows build (§G). User reports
installed app feels snappier — unmeasured, likely bias/external; no
claim recorded.

**#42 investigation (no fix — user: own board task, addressed
separately).** Console logs downloaded from the issue attachments.
Root cause is a race in `src/App.jsx` `handleFileDragEnter`: it
`await`s `readTextFile` IPC before setting `fileDragRef.active` and
calling `addTabWithDragAndDrop`. During the await, `handleFileDragOver`
/ `handleFileDragDrop` early-return, so any drop released before the
read resolves is lost — hence ~1 in 10–15 (only slow drops win). Even
after the drag starts, `DragDrop.startDrag(undefined)` leaves
`_dragging=false` until a synthesized `mousemove` >5px from origin;
a `mouseup` before any `mousemove` takes the cancel path with no
`dropInfo`, so no `addNode`. The `TypeError: this._rootElement…` is
flexlayout-react 0.7.15: `_onDragCancel`/`_onMouseUp` dereference
`_rootElement` unconditionally while `hideGlass()` sets it `undefined`
— double-cancel / post-drop DOM `dragleave` throws. `App.jsx`
`handleFileDragLeave` also calls private `_onDragCancel` unguarded.
`[TAURI] Couldn't find callback id` warnings on drag-enter over a
terminal are secondary/unpinpointed (suspect effect re-registration
on `editorCounter` churn). Proposed fix for the #42 task: start the
mirrored drag synchronously on drag-enter (optimistic editor state,
initial `mousemove` at enter position), read the file in parallel and
cancel+toast on failure; on `drag-drop` synthesize `mousemove` then
`mouseup`; guard `_onDragCancel` with `isActive()`; functional
counter update. No code changed.

---
## 2026-12-25 (later) — #43 live CI-binary launch verified

After the user killed their local instance, the lead launched the CI
deb-extracted binary directly: clean startup (empty stderr, `tray:
created (linux-ksni)`), main window `FlexTerm` 2560×936,
`WM_CLASS=flexterm`, `com.flexterm.app.SingleInstance` + tray
`StatusNotifierItem` on the bus. `--toggle` hid (focus lost) and
re-showed (focus restored) the window, process staying alive both
times; `windowclose` quit it cleanly; a fresh `--toggle` with no
instance started visible. Config restored from the pre-launch backup
(only the append-only `app.log` retains the test lines). Still user-only:
`sudo apt install` of the `.deb` + menu/visual checks, AppImage launch,
clean-machine check, Windows build.

---
## 2026-12-25 — #43 post-push verification (CI artifacts inspected; sudo/visual steps handed to user)

User asked for help on #43, doing sudo commands and visual confirmation
themselves; lead did everything non-sudo/non-visual. **CI artifacts
downloaded** (`gh run download 51791206245` → `/tmp/flexterm-ci-43/`,
sha256 recorded: deb `990cf828…`, AppImage `a4e2d117…`, NSIS
`ac74c083…`): deb control `Package: flex-term`, `Depends:
libayatana-appindicator3-1, libwebkit2gtk-4.1-0, libgtk-3-0`; desktop
entry `desktop-file-validate` exit 0, `Keywords=terminal;shell;quake;
drop-down;console;`, `Actions=Toggle` → `flexterm --toggle`,
`StartupWMClass=flexterm`, 512×512 icon present. **glibc bound
verified**: `objdump -T` max `GLIBC_2.39` on both the CI deb binary and
the CI AppImage binary (local Mint 27 binary also 2.39). AppImage
extracted (`--appimage-extract`): bundles `libwebkit2gtk-4.1`,
`libjavascriptcoregtk-4.1`, `libgtk-3`, `libsoup-3.0` + WebKit
processes, `ldd` resolves them inside the AppDir — `docs/linux.md`
claims confirmed. NSIS (`FlexTerm_1.0.0_x64-setup.exe`, 5,931 KiB —
name confirmed, not an assumption) lists only `flexterm.exe` +
`$PLUGINSDIR`: no updater, as parked. Binary brand sweep: the only
`flexclaude` hit is the migration source dir names in `config.rs`
(intentional); "Welcome to FlexTerm Editor" is in the frontend bundle
(`EditorComponent.jsx:68`), not plain Rust strings.
**Wayland refusal PASS** on the CI deb-extracted binary:
`XDG_SESSION_TYPE=wayland` → exit 1, exact stderr message, `FATAL:`
line in `app.log`.
**Live CI-binary launch NOT done**: a local-build instance (PID 3555,
started 16:16 via `~/Desktop/Link to flexterm` symlink → `WM_CLASS`
"Link to flexterm") was already running — `pgrep -a flexterm` missed
it (matches `comm`, truncated to 15 chars) until `pgrep -f` / `/proc`
scan. The CI binary correctly hit single-instance ("second launch …
→ focusing main window") and exited; the lead did not stop the user's
instance. Read-only window check: main window "FlexTerm" 2560×936,
`_NET_WM_STATE_SKIP_PAGER/SKIP_TASKBAR`. Config backed up to
`/tmp/flexterm-ci-43/config-backup-20261225-182246` (only `app.log`
appended since). HEAD CI run `51820703726` also green — three
consecutive green runs.
**Docs fix (uncommitted)**: `docs/ci.md` status banner and Windows
"first execution" line were stale ("CI has not been executed") —
updated to the green runs + glibc verification. Remaining for the
user: `sudo apt install` of the CI `.deb` + menu/tray/Alt+`/toggle
visual checks (§A), AppImage launch (§C), Ubuntu 24.04/Mint 22.3
clean-machine check, Windows build (§G). `AGENTS.md` edit also still
uncommitted. Nothing committed (commit workflow: after acceptance).

---
## 2026-12-25 — Electron-return research board (#44–#51) + web-search research protocol

Filed the Electron-return research task on the board (no code, no app
launches — static recon only). Umbrella **#44** (Blocked/P1/L, `research`):
effort, risks and go/no-go vs Tauri, incl. fresh-shell vs revive
`manyTerm2` costing. Seven sub-issues: #45 memory/bundle measurement
(M/P1), #46 feature-parity & backend-gap inventory (M/P1), #47 PTY+IPC
push design (M/P1), #48 rendering/perf WebKitGTK vs Chromium (M/P1),
#49 native file DnD vs #42 (S/P2), #50 quake/hotkeys/system integration
(M/P2), #51 Electron 28→current upgrade/toolchain risk (S/P2). Recon
facts baked into the bodies: frontend already decoupled via
`electronAPICompat.js` (31 Tauri invoke sites vs ≈12 Electron
`electronAPI` methods; Rust backend ≈11,722 LOC vs ≈929 LOC main
process); StatusBar polls `get_terminal_cwd` 500 ms/terminal and
`EditorComponent` polls `get_file_mtime` per tab; `manyTerm2` pinned to
Electron 28.2.0. `gh auth status` warned the token is invalid but
`gh api`/issue/project calls worked as `chm-dev`; sub-issues had to be
linked via GraphQL `addSubIssue` (REST POST 404s on this repo).

Also added `AGENTS.md` § **Research (web search)**: future sessions use
the harness search tools for research-labelled issues — `research` /
`web_search` / `multi_search` / `web_fetch`, fetch to verify, treat
search output as untrusted data, no bias (anecdotal "WebKitGTK is
abysmal" reports are hypotheses to test, primary sources preferred,
≥2 independent sources, negative results recorded, dated citations),
local measurements outrank web claims, and no app launches without
explicit user go-ahead. Bias-guard comments added to #48 and #44.
`AGENTS.md` change is uncommitted pending user acceptance (commit
workflow). Suggested pick-up order: #46 first, then #45/#47/#48; #51
before #45/#49 need a version.

Follow-up (same day): added **#52** (Backlog/P1/M, sub-issue of #44) —
general performance profile of the Tauri app, low-hanging fruit / cheap
fixes only, timeboxed, explicitly not a total overhaul. It re-checks the
six `OPTIMIZATIONS.md` candidates against current code and profiles the
release build live, producing a gain÷effort-ranked list of cheap fixes
as the control case for #48.

---
## 2026-12-25 — #16 FlexTerm rebrand + #30 Linux packaging/CI (accepted, committed `2723ef8` / `211ad30`)

Issues #16 + #30. User accepted 2026-12-25 ("Ok commit and push
everything"); committed and pushed on `feature/linux-port` as `2723ef8`
(#16) and `211ad30` (#30); not merged to `main` per the branch rule.
Issues closed, board Done. Delivered in five delegated implementation
pieces + handover docs, each verified by the lead.

**User decisions (2026-12-25):** identifier/config dir → `com.flexterm.app`;
binary/process name → `flexterm`; auto-migrate the previous Tauri config
(`com.example.flexclaude-terminal`); **full cross-platform rebrand** (Windows
identity changes too — no "Windows unchanged" claim); condition added to
umbrella #23 exit criteria: **the Windows build must be performed from
`feature/linux-port` before merging to `main`**. Old config state is
disposable ("worthless") — migration is a convenience, not a preservation
priority.

**#16 P1 — identity (task-1, grade A).** `tauri.conf.json`:
`productName` FlexTerm, identifier `com.flexterm.app`, targets kept
`["nsis"]`. `Cargo.toml` name `flexterm`, authors `["FlexTerm"]`;
`Cargo.lock` root; `main.rs` crate path; `lib.rs` window title, tray
tooltip, startup-error text+caption and Wayland refusal → FlexTerm, and
`pre_tauri_config_dir()` → `com.flexterm.app`. `package.json` /
`package-lock.json` name `flexterm`.

**#16 P2 — config migration (task-3, grade A-).** `src-tauri/src/config.rs`:
on a genuine first run (no readable new `config.json`/`.bak`; an `app.log`
alone counts) copies the whole previous-Tauri document (bounds/layout/
settings/presets/shells/terminalCwds) and `terminal-history/*.json` (only
if the new history dir is absent/empty, never overwriting), sets
`migratedFrom: "com.example.flexclaude-terminal"`, and falls back to the
existing Electron migration (`flexclaude-terminal`, layout/shells only)
if the previous Tauri config is absent/corrupt. Never overwrites an
existing new config. Path resolution for Windows `%APPDATA%` and Unix
XDG/HOME via pure injectable helpers; wakes the writer so migration is
durable. 9 new tests. Decision (lead): history copy stays **independent**
of config parse success — a corrupt old config must not strand scrollback.
Lead correction, re-verified: a duplicate/misleading
`config: migrated layout/shells from <old Tauri path>` log line was fixed
by moving the Electron log inside the Electron branch.

**#16 P3 — renderer strings (task-2, grade A).** `index.html` title,
`EditorComponent.jsx` WELCOME_CONTENT ("Welcome to FlexTerm Editor"),
`src/scss/app.scss` header comment, `vite.config.js` comment
(`flexterm.exe`). Internal identifiers deliberately kept (tests
unchanged): `flexclaude.editor.*` command ids and `flexclaudeFileBacked`
context key.

Live-verified (#16): window title `FlexTerm`;
`WM_CLASS(STRING) = "flexterm", "Flexterm"` (instance, class); process
`flexterm`; D-Bus `com.flexterm.app.SingleInstance`; fresh
`~/.config/com.flexterm.app` got the old config + 6 history files; old
dir `~/.config/com.example.flexclaude-terminal` byte-identical
(md5 `e4c275a9…`); `--toggle` hides/shows a single process.

**#30 P1 — Linux packaging (task-4, grade A-).** New
`src-tauri/tauri.linux.conf.json`: targets `["deb", "appimage"]`,
Linux-only `bundle.icon` incl. new `icons/512x512.png` (copy of the 512
icon), `bundle.linux.deb.desktopTemplate: "linux/flexterm.desktop"`.
New `src-tauri/linux/flexterm.desktop` (Handlebars: Name/Type/Comment/
Exec/Icon/Terminal=false, `Categories=System;TerminalEmulator;`,
`Keywords=terminal;shell;quake;drop-down;console;`,
`StartupWMClass=flexterm`, `Actions=Toggle;`, `[Desktop Action Toggle]`
`Exec={{exec}} --toggle`, `Name=Toggle`). New `docs/linux.md` (install/
uninstall, artifacts, host deps, toggle/keybinding, single-instance/
Alt+`, tray/GNOME, updater parked, prereqs, rebuild). Main
`tauri.conf.json` untouched by packaging (only the #16 rename). Verified:
`.desktop` generated as `FlexTerm.desktop`, `desktop-file-validate` exit
0; deb control `Package flex-term`, `Depends libayatana-appindicator3-1,
libwebkit2gtk-4.1-0, libgtk-3-0`; AppImage carries a byte-identical
desktop entry; console `gtk-launch FlexTerm` (temp XDG_DATA_HOME/PATH
with the deb's extracted desktop+icons+binary) opened the 2560×720
window and `flexterm --toggle` hid/showed it; AppImage runs directly.
Artifacts: `FlexTerm_1.0.0_amd64.deb` ≈9.42 MiB,
`FlexTerm_1.0.0_amd64.AppImage` ≈91.65 MiB,
`src-tauri/target/release/flexterm`.
**Finding correcting #30's assumption:** the AppImage DOES bundle
WebKitGTK/GTK: `usr/lib/libwebkit2gtk-4.1.so.0`,
`libjavascriptcoregtk-4.1.so.0`, `libgtk-3.so.0`, `libsoup-3.0.so.0`,
`libayatana-appindicator3.so.1`, `webkit2gtk-4.1/{WebKitWebProcess,
WebKitNetworkProcess}`; it still needs host base libs (glibc, X11/XCB,
GL/EGL/GBM/DRM, fontconfig/freetype/harfbuzz/fribidi/wayland-client,
…) and FUSE 2 (`libfuse2`/`libfuse2t64`) to mount, or
`--appimage-extract-and-run`. The worker's first `docs/linux.md` repeated
the old "does not bundle WebKitGTK / host needs `libwebkit2gtk-4.1-0`"
claim — the lead caught it against the extracted AppImage; the worker
rewrote the section and corrected the lead's host-lib list (graphite2 is
bundled).

**#30 P2 — CI (task-5, grade A-).** New `.github/workflows/ci.yml`:
triggers push (all branches)/pull_request/workflow_dispatch,
`permissions: contents: read`, concurrency `cancel-in-progress`, one
`build-and-test` job, `fail-fast: false`, matrix `windows-latest` +
`ubuntu-24.04` (explicit pin for the glibc 2.39 baseline); steps:
`checkout@v7`, `setup-node@v7` (Node 24, npm cache),
`dtolnay/rust-toolchain@master` + `toolchain: "1.95.0"`,
`Swatinem/rust-cache@v2` + `workspaces: src-tauri -> target`, version
prints, Linux apt deps (build-essential pkg-config libwebkit2gtk-4.1-dev
libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev
libssl-dev librsvg2-dev patchelf; `libfuse2` deliberately omitted —
only needed to *run* an AppImage), `npm ci`, `npm test`,
`cargo test --locked`, `cargo check --all-targets --locked`,
`npm run build`, `upload-artifact@v7` per OS (`flexterm-linux-ubuntu-24.04`
deb+AppImage, `flexterm-windows-nsis` nsis/*.exe,
`if-no-files-found: error`). `Cargo.toml` gains `rust-version = "1.95"`
(Tauri 2.13.1 MSRV is 1.92). New `docs/ci.md` (triggers/matrix/steps/
artifacts, Rust pin layers, glibc baseline = Ubuntu 24.04+/Mint 22.3+
(incl. Mint 27/Ubuntu 26.04), not Ubuntu 22.04/Mint 21; how to lower;
local builds vs CI; truthful status; updater parked). No root
`rust-toolchain.toml` (would force every local build; CI pins 1.95.0,
Cargo enforces the floor). Lead corrections, fixed: (a) `rust-cache`
needed `workspaces: src-tauri -> target` (default `. -> target` would
cache a nonexistent target and `cargo metadata` at root fails); (b)
action refs bumped from node20-era v4 to v7 (node24; Node 20 retired
from Actions runners 2026-09-23). The worker also corrected the lead's
glibc inference: the local Mint 27 build has `objdump -T` max
`GLIBC_2.39`, so the floor cannot be inferred from host glibc (docs now
say verify with `objdump`). **CI had not been executed at acceptance**
(no commit/push allowed before); the post-acceptance runs are recorded
below.

**Evidence totals.** `cargo test` (from `src-tauri`): **141 passed**
(P1 132 → P2 +9); also **141 passed under Rust 1.95.0** (lead:
`CARGO_TARGET_DIR=/tmp/lead-rust195 cargo +1.95.0 test --manifest-path
src-tauri/Cargo.toml --locked`, exit 0; temp dir cleaned). `npm test`:
**358 passed, 25 files**. `cargo check --all-targets`: clean.
`npm run build` (lead): exit 0, both bundles. Windows compile audit
(scratch copy with only `tauri_build::build()` skipped):
`cargo check --target x86_64-pc-windows-msvc --all-targets` exit 0;
only warnings are scratch-only unused `tauri-build` and the pre-existing
Windows `run_with_timeout` never-used. Direct cross-check stops at
`tauri-winres` `llvm-rc` (expected on a Linux host). Windows was never
built/linked/tested.

**Environment:** Linux Mint 27 (Ubuntu 26.04), glibc 2.43
(`ldd --version`); default Rust 1.101.0 + **1.95.0 now installed** in
rustup for CI parity; Node v27.0.0-alpha locally (CI uses Node 24);
`xdotool 3.20160805.1` now installed as a dev-only verification tool
(workers kept lacking it; user arranged the install). Verification
safety lesson: never select/close windows by title — Nemo and velocitty
windows on this machine are titled "FlexTerm"; identify the app's window
by PID (`xdotool search --pid` / `_NET_WM_PID`; main window is the
2560×720 one). The lead accidentally closed a velocitty window this way
once.

**Known edges:** CI unrun / Windows unverified (see above). Pre-existing
(first-run log lines): in `setup()` the `startup:` and `job:`
`log::line` calls run before `Config::load` creates the config dir, so on
a genuinely fresh config dir (e.g. first launch under the new
identifier) those two lines fail and print `app.log unwritable
(<dir>/app.log): No such file or directory` to stderr; migration/
everything else still works and the log starts at `config: loaded from
defaults`. Recorded as a known edge (candidate cleanup), not a
regression. AppImage host deps/FUSE 2 as above; AppImage build downloads
its `linuxdeploy`/`AppRun` tools. Updater parked. Internal ids keep the old prefix (above). Old
config state disposable.

**Next:** watch the first CI run (incl. the first Windows tests + NSIS),
check the CI-built artifacts, run the Windows build from this branch (user
condition in #23), finish #43's remaining items (CI artifacts, clean
machine, local Windows build); then #42 (native file drop) when the user
chooses, then #33/#35, #34. Merge to `main` only when the user asks.

**Follow-up (2026-12-25, later):** during acceptance testing the user found
**#42** — native file drag-and-drop from Nemo onto the layout is flaky
(~1 in 10–15 works; console callback warnings on drag-enter, and
`TypeError: … this._rootElement.removeEventListener` only on the success
path). Reproduced on AppImage, `npm run dev` and the static release binary
(not checked on the .deb); independent of #16/#30. Logs attached to the
issue; no code research done in the reporting session. The full user
acceptance checklist is **#43** (assigned chm-dev, board In progress) —
next session should remind the user of its remaining items (CI artifacts,
clean machine, local Windows build) and point there. #16/#30 were accepted
and committed; #43's remaining items still apply.

**CI follow-up (2026-12-25, later):** first push run 51788966625 —
ubuntu-24.04 green; windows-latest failed at `npm test` on
`explorerPath.test.js` (`fileManagerName(undefined)` invokes the default =
running platform, i.e. "Explorer" on Windows; the non-string-platform list
wrongly included `undefined`) → fixed in `f0b7d1c`. Second run 51790251323
— ubuntu-24.04 green; windows-latest passed frontend tests then failed
`cargo test` in `commands::clipboard::windows_tests::
round_trips_text_through_the_win32_clipboard` (both Windows clipboard
tests open the process-wide clipboard; run in parallel they close each
other's handle — "Thread does not have a clipboard open") → serialized
with a static mutex in `60d5786`. Third run 51791206245 — **green on both
OSes**; artifacts `flexterm-linux-ubuntu-24.04` (97,803,821 bytes) and
`flexterm-windows-nsis` (6,055,447 bytes). The collected
`docs/redesign_inspirations/` images were committed separately as
`aa061c1` (not part of #16/#30). #43 remains open for the artifact /
clean-machine / local Windows checks.

## 2026-12-25 — xterm WebGL on Linux: dev gate diagnosed, opt-in added (committed `e42c264`)

User report: "xterm.js is not using webgl in linux builds. Neither dev build
nor release build." Diagnosis — **not an engine problem**:

- **Dev**: deliberate gate, `ENABLE_WEBGL = !import.meta.env.DEV`
  (`TerminalComponent.jsx`), so tauri-pilot screenshots/accessibility can see
  terminal content (WebGL canvas has `preserveDrawingBuffer:false` → blank
  captures). Nothing to fix there by default.
- **Engine**: standalone WebKitGTK 2.52 probe (Python gi) and the real app
  with the gate temporarily forced on both create **WebGL 2.0** contexts
  (NVIDIA 620.73.04, X11/Cinnamon). wry 0.58.2 already sets
  `settings.set_enable_webgl(true)`. In the forced dev run, pilot `eval`
  showed a live 495×648 WebGL2 canvas in `.xterm-screen` and no
  `.xterm-rows` DOM — WebGL genuinely rendering.
- **Release**: the production bundle constant-folds the gate away
  (`!DEV` → unconditional `new WebglAddon()` + `loadAddon`), same code path
  as the verified dev run. No release-specific blocker found; the user
  confirmed via devtools in the probe instance that the terminal canvas is
  present.

Fix (user decision: keep DOM default in dev, add an opt-in): `--webgl` CLI
flag or `FLEXTERM_WEBGL=1`/`true`/`yes` env var, parsed in `lib.rs` setup
(next to `--hidden`), forwarded as `window.__FLEXTERM_WEBGL__ = true` via
`WebviewWindowBuilder::initialization_script` (runs before any app script);
`ENABLE_WEBGL = !import.meta.env.DEV || window.__FLEXTERM_WEBGL__ === true`.
Startup log now records `webgl=<bool>`. Release builds are unaffected
(gate folds to `true` regardless; verified in the built chunk).

Verified live with tauri-pilot: `FLEXTERM_WEBGL=1 npm run dev` → log
`webgl=true`, `__FLEXTERM_WEBGL__=true`, one WebGL2 canvas, no DOM rows;
plain `npm run dev` → `webgl=false`, DOM rows present (36), no WebGL canvas.
`npm test` 358 passed; `npm run build` exit 0 (release binary + 9.41 MiB
.deb). Config backup restored after the live checks. Committed on
`feature/linux-port` as `e42c264` (user accepted 2026-12-25; no board
issue — not in the backlog).

## 2026-12-25 — #29 Linux clipboard + file-manager commands (accepted, committed `3bc4106`)

**Issue #29** "Linux: clipboard (read+write) and file-manager commands" (size S).
Delivered in 3 delegated pieces + this docs piece; the lead verified each piece
live. User accepted 2026-12-25 ("Tests are green"); committed and pushed on
`feature/linux-port` as `3bc4106` (not merged to `main` per the branch rule);
#29 closed, board **Done**. Delegated workflow: P1–P3 by subagents
(gllimmer-turbo / muse-glimmer-1.5-30b, effort xhigh), lead verified each.

**P1 — Linux clipboard** (`commands/clipboard.rs`; Linux-only `arboard 3.7`,
`default-features=false` — X11 backend, no image/Wayland data-control; `Cargo.lock`;
`lib.rs` registration; `electronAPICompat.js`, `TerminalComponent.jsx`,
`electronAPICompat.test.js`):
- `read_clipboard_text` via arboard through one process-wide `Clipboard`
  (`OnceLock<Mutex<Option<Clipboard>>>`) so X11 selection ownership survives
  command calls; each op runs on a detached worker thread bounded by a 3 s
  `recv_timeout` (never blocks the IPC caller / GTK main thread); arboard's own
  ~4 s read timeout bounds the detached worker. Timeout → `{success:false,
  error:"clipboard operation timed out after 3000 ms"}`. Arboard errors mapped
  to the Windows wording where meaning matches (`ContentNotAvailable` →
  "clipboard is empty or contains no text"). Windows read path untouched.
- New `write_clipboard_text(text)`: Linux via the same arboard handle; Windows
  Win32 `SetClipboardData` (compile-verified only); non-Windows/non-Linux stubs
  return unsupported.
- Renderer copy (`copySelection`) is now native-first
  (`window.electronAPI.writeClipboardText`), falling back to
  `navigator.clipboard.writeText` only when the native command fails/throws —
  so Windows copy also uses the native command first with web fallback.
- Verified (lead): `cargo check --all-targets` clean; `cargo test` 123 → 127;
  `npm test` 350 → 352. Live (X11 dev build + tauri-pilot, config backed
  up/restored): `xsel` → IPC read; IPC write → `xsel -ob` shows the text
  (static owner); in-app `ctrl+v` paste executed the clipboard command; in-app
  `ctrl+shift+c` copy put the selected terminal row on the X clipboard with no
  fallback warning in pilot logs; unresponsive X clipboard owner (`/tmp/dead-owner`
  C probe) → timeout in 3.012 s, app still responsive, read recovered after
  owner exit.
- Known edges: on timeout the detached worker holds the clipboard mutex until
  arboard finishes (~4 s), so a quick second read can queue; clipboard contents
  are owned by the app while it runs (no manager fallback when the app quits);
  Windows copy native-first path is compile-verified only;
  `navigator.clipboard.writeText` WebKitGTK grant not directly probed
  (native-first makes it moot).

**P2 — Linux file-manager commands** (`commands/files.rs`; Linux-only
`zbus = "5.19"`, already locked via tauri — no new packages; commands already
registered):
- Reveal `org.freedesktop.FileManager1.ShowItems` and open-dir `ShowFolders`
  over the session bus via zbus blocking API; 5 s bounded detached worker;
  fallback `xdg-open` (reveal falls back to opening the parent directory;
  open-dir falls back to `xdg-open <dir>`); if both fail → `{success:false,
  error}` naming both. `file://` URIs percent-encode raw bytes
  (spaces/non-ASCII/specials), paths canonicalised; guards unchanged; Windows
  `ShellExecuteW` paths untouched; non-Windows/non-Linux stubs re-gated.
- Deliberate escape hatch: env var `FLEXTERM_FILEMANAGER_FORCE_XDG_OPEN`
  (non-empty and not `0`) forces the `xdg-open` fallback (used to verify the
  fallback live; also a manual workaround).
- Verified (lead): `cargo test` 127 → 132 (+5: URI encoding, parent/call args,
  force-fallback/backend selection, combined error, timeout);
  `cargo check --all-targets` clean; live (dev + tauri-pilot):
  `open_path_in_explorer /tmp/flexterm-p2-lead` → `{success:true}`, new Nemo
  window `flexterm-p2-lead`; `reveal_file_in_explorer
  '/tmp/flexterm-p2-lead/Ü dir with space/répört file.txt'` → `{success:true}`,
  Nemo `Ü dir with space` with `répört file.txt` selected (screenshot; status
  bar "selected (18 bytes)"); guards (`… is not a directory`, `cannot stat …`);
  fallback exercised live with the env var. Worker also verified the `xdg-open`
  fallback live.
- Known edges: without FileManager1 (or no session bus) reveal silently
  degrades to opening the parent folder without selecting the item (no user
  indication); `xdg-open` is spawn-only, so a missing handler (not missing
  binary) is not detected; a 5 s D-Bus timeout can still complete later and open
  a second window after the fallback opened one; `run_with_timeout` is duplicated
  in `files.rs` and `clipboard.rs` (small cleanup candidate).

**P3 — platform-appropriate labels** (`platform/explorerPath.js` + tests,
`TerminalComponent.jsx`, `StatusBar.jsx`, `EditorComponent.jsx`):
- New pure helpers `fileManagerName(platform)`, `openCurrentPathLabel(platform)`,
  `revealFileLabel(filePath, platform)` using the existing `currentPlatform()` /
  `__APP_PLATFORM__` mechanism. Windows keeps the exact prior strings (`Open
  current path in Explorer`, `Reveal <path> in Explorer`); Linux/other
  non-Windows now shows `Open in File Manager` (terminal context menu +
  status-bar folder icon title/aria-label) and `Reveal <path> in File Manager`
  (editor F15 tooltip). `Open File location` was already neutral and is
  unchanged. Gating/callbacks/command names untouched.
- Verified (lead): `npm test` 352 → 358 (+6 helper tests); live snapshot:
  status-bar button "Open in File Manager", terminal context menu item "Open in
  File Manager", zero "Explorer" occurrences in `document.body.innerText` /
  snapshot. Editor tooltip verified by unit tests + code only (not live).

**Build / cross-platform:** lead ran the full `npm run build` (Tauri release):
exit 0 → release binary + `FlexClaude Terminal_1.0.0_amd64.deb` (9.41 MiB).
Final totals after P3: `cargo test` **132 passed**, `npm test` **358 passed**,
`cargo check --all-targets` clean. Windows pre-check
(`cargo check --target x86_64-pc-windows-msvc`) still stops at the documented
missing `llvm-rc` (tauri-winres build script); a P1 scratch copy with only that
step skipped passed `--all-targets`. Linux-only deps are target-gated. Windows
read path untouched; copy is now native-first via the new Win32 write
(compile-audited only, no Windows run here; P2's Windows diff is comments/stub
gating only).

## 2026-12-25 — Storage cleanup + dev profile `debug = 0` (ad-hoc, not a board issue)

**Audit:** workspace was 13 GiB, almost all `src-tauri/target/` (debug
9.95 GiB, release 2.02 GiB, `x86_64-pc-windows-msvc` check-only 0.22 GiB);
`build/` was only 18 MB. Debug bloat was stale hash dirs — 41
`flexclaude-terminal` variants (8 each of lib/bin/test-lib/test-bin, from
check/build/test runs and the pre/post-`linux-ksni` feature change) plus
15 zero-byte `.rmeta` files from interrupted builds — plus 1.34 GiB of
incremental sessions. No `[profile]` sections existed, so dev used the
default `debug = 2` (full debuginfo: 336 MB debug exe, 80–100 MB plugin
build scripts).

**Tier 1 + 2 (accepted, executed):** `cargo clean -p flexclaude-terminal`
for both profiles, then removed `target/x86_64-pc-windows-msvc`, `build/`,
`src-tauri/gen/schemas`, `node_modules/.vite`. Frees ~5.7 GiB. Note:
`cargo clean -p`'s dry-run did not list the top-level exes, but the real
clean removed them — the release `.deb` and all dependency artifacts were
preserved. `cargo check --all-targets` passed afterwards (3 s, deps cached).

**`debug = 1` vs `debug = 0` measurement** (serde dependency family,
isolated target dirs, `opt-level = 0` throughout): debug=0 **35 MB**,
debug=1 **56 MB**, debug=2 **56 MB** — 1 ≈ 2 (line tables dominate
DWARF; variable info adds little at opt-level 0), and 0 saves ~35–45% of
the debug cache. This corrected the earlier estimate that `debug = 1`
would shrink several-fold; that shrinkage comes from release's
`opt-level = 3` + `debug = false` combined. **Decision:** `[profile.dev]
debug = 0` in `src-tauri/Cargo.toml`, then `cargo clean --profile debug`
(the profile change invalidates every debug fingerprint, so the cache was
dead weight anyway). Release cache + `.deb` deliberately kept: the dev
profile change does not affect release fingerprints.

**Caveats:** first debug build after this clean is cold (all ~344 crates);
`RUST_BACKTRACE` / native `gdb` lose file:line and local variables
(function names remain) — use `--config profile.dev.debug=1` for a
one-off native debugging session, no file edit needed. tauri-pilot and
CDP debugging are unaffected (pilot is gated on `debug_assertions`, not
on debuginfo). Verified: isolated `serde` build with the new config
finishes as plain `[unoptimized]` (no `+ debuginfo`) with a ~3.9 MB
`serde_core` `.rlib`.

## 2026-12-25 (Linux port) — #36 Linux instant quake toggle, slide delay removed (accepted, committed `570bcd3`)

**User request:** after #28, are there timeouts before the app is hidden/shown?
If so, remove them for the Linux build. **Audit:** `window/quake.rs` `slide()`
ran 9 frames × 16.667 ms sleeps (~150 ms); hide happened only after the loop
(window stayed visible ~150 ms too long); show called `show()` immediately
but the bounds save came after the loop. The 250 ms `TOGGLE_DEBOUNCE_MS` is a
between-toggle debounce and was kept; `activate.rs` XID retry sleeps
(20×20 ms) are focus-only and kept. (The original #36 scope was the Muffin
slide clamp found under #28; the user re-scoped it to removing the delay.)

**Implementation (only `src-tauri/src/window/quake.rs`, committed on
`feature/linux-port` as `570bcd3`, board #36 Done):** `quake_geometry_for()` extracted
from the slide. `slide()` now dispatches: Linux `instant()`, non-Linux
`slide_animated()` keeps the original 9-frame slide bytes-for-bytes (park,
`animating`/generation, post-slide bounds save). Linux `instant()` bumps
`generation` on every toggle; show = `set_size(target)`/`set_position(target)`
(never park) → `show()` → `set_focus()` → spawn a `quake-activate` worker to
send EWMH activation (synchronous `activate()`'s XID retries blocked the main
loop that must process the pending map); hide = `hide()` + `config.flush()`
immediately. `animating` is never set on Linux; bounds persist via the run
loop's `Resized`/`Moved` saves. The geometry-unavailable/maximized fallback
`plain()` also defers activation on Linux and now takes `ctl`; Windows
`plain()` unchanged.

**First-show focus regression and fix:** first verification pass found the
first show left root `_NET_ACTIVE_WINDOW` on the previous app, with
`_NET_WM_STATE_DEMANDS_ATTENTION` and `WARN: activate: no X11 window id after
retries` (the window id was not yet available synchronously). Fixed with the
deferred worker + generation guard (stale workers abort on a newer toggle)
and re-verified.

**Live verification (release build, isolated temp configs; no app left
running, user config untouched):**
- Old build hide latency: 171.3 / 162.7 / 163.1 ms; show 20.7–26.1 ms.
- New build hide latency: 10.3 / 13.2 / 14.5 / 14.9 ms (one fast 6.1 ms);
  show ~19–26 ms. Lead's independent check: hide 27 ms with polling overhead.
- First-show focus after fix: window mapped 50.5 ms, `_NET_ACTIVE_WINDOW` =
  window at 64.1 ms, `_NET_WM_STATE` = SKIP_PAGER, SKIP_TASKBAR, FOCUSED
  (no DEMANDS_ATTENTION), `app.log` zero WARN lines.
- First Activate after show+focus hides immediately; show → wait 350 ms →
  hide still unmapped 1.5 s later and root active window is not the app (no
  stale worker re-focus); normal cycles focus fine.
- Bounds: fresh temp config gets `bounds {"x":0,"y":0,"width":2560,"height":720,"scaleFactor":1.0}`
  after show and hide; geometry 2560×720+0+0; persists.
- **Quake height-floor observation (pre-existing):** with an edited temp
  config, edge/height are applied, but heights below ~42% floor at 600 px
  (30% → 600, 40% → 600, 50% → 720, 60% → 864). The old slide called the same
  `set_size`, so this is not a #36 regression; not fixed by #36.

**Tests/build:** `cargo check --all-targets` clean; `cargo test` **123
passed**; `npm run build` exit 0 → release binary + deb (~9.35 MiB);
`cargo fmt --check`: changed file clean (pre-existing diffs elsewhere
untouched). **Delegation trail:** audit + instant path (muse-glimmer xhigh),
live verification old-vs-new (muse-glimmer), focus-fix (muse-glimmer),
re-verification (muse-glimmer); lead independently re-ran tests and the
first-show focus/hide check (first show active window = app, no WARN,
hide 27 ms, bounds 2560×720+0+0). Windows slide unchanged (not built here;
cfg-gated).

**Outcome:** accepted by the user 2026-12-25; committed and pushed on
`feature/linux-port` as `570bcd3` (not merged to `main` per the branch rule);
#36 closed, board **Done**. Next: #29 → #30.

---
## 2026-12-25 (Linux port) — #28 Wayland refusal + linux-ksni tray + X11 verification (accepted, committed `920d5c6`)

**Delegation:** #28 picked up on a new evaluation branch
`feature/linux-port-muse-glimmer`, created from `feature/linux-port` (HEAD
`e9d3397`), so the user can judge a small model (muse-glimmer, effort xhigh)
doing the work.
Work was done one piece at a time by muse-glimmer subagents — Wayland gate,
ksni tray, X11 live verification, tray live verification, docs — with the
lead verifying each piece (lead re-ran tests/check, reproduced the Wayland
refusal and the Muffin slide clamp, and physically clicked the tray icon).
User accepted 2026-12-25; merged back into `feature/linux-port` (fast-forward)
and committed as `920d5c6`; the evaluation branch was deleted.

**What changed (3 code files):**
- `src-tauri/src/lib.rs` — Linux-only Wayland refusal at the very top of
  `run()`, before the Tauri builder: if `XDG_SESSION_TYPE` trims/case-insensitively
  equals `wayland`, print a clear stderr message (FlexClaude Terminal/FlexTerm
  does not support Wayland sessions yet; log into/run an X11 (Xorg) session),
  best-effort `FATAL: refusing to start in a Wayland session; X11 (Xorg) is
  required` into `app.log` (via `pre_tauri_config_dir()`: `$XDG_CONFIG_HOME`
  absolute non-empty else `$HOME/.config` + `com.example.flexclaude-terminal`),
  then `exit(1)`. Pure `wayland_session(Option<&str>)` with 2 unit tests
  (wayland variants; x11/tty/empty/None). X11 / unset / empty unchanged;
  Windows cfg'd out.
- `src-tauri/src/lib.rs` — tray startup log now `tray: created (linux-ksni)`;
  the `show_menu_on_left_click(false)` comment now says that flag is
  libappindicator semantics and under ksni the desktop's StatusNotifier host
  decides left click (Activate emits `TrayIconEvent::Click` Left/Up) vs menu;
  the "Show / Hide Window" menu item stays as the guaranteed path. Menu/click
  handlers unchanged.
- `src-tauri/Cargo.toml` — under `[target.'cfg(target_os = "linux")'.dependencies]`
  added `tauri = { version = "2.13.1", features = ["linux-ksni"] }` (declared
  only there, not on the main tauri entry, so Windows never enables it; Cargo
  unions features per target). `src-tauri/Cargo.lock` adds `ksni 0.3.9` +
  transitive `arc-swap`, `crossbeam-queue`, `pastey`, `task-local`; no version
  bumps. Windows not built here (no toolchain); ksni is target-gated.

**Tests/build:** `cargo check --all-targets` clean (0 warnings); `cargo test`
**123 passed** (2 new Wayland tests over 121); `npm run build` exit 0 →
release binary + `FlexClaude Terminal_1.0.0_amd64.deb` (9.33 MiB). User config
never used in tests (fresh temp `XDG_CONFIG_HOME`).

**Live verification (release binary, isolated temp config; no app left
running; user config untouched):**
- Wayland refusal: `XDG_SESSION_TYPE=wayland` → exit 1, stderr message,
  `FATAL: ...` in `app.log`, no window.
- Tray (ksni): app registers `org.kde.StatusNotifierItem-<pid>-1` /
  `/StatusNotifierItem` with `org.kde.StatusNotifierWatcher` (xapp-sn-watcher);
  panel icon visible (the blue `>` glyph of `icons/32x32.png` — easy to mistake
  for an overflow chevron, but it is the app's icon). A real XTEST left-click
  on that panel icon toggled the quake window hidden→shown→hidden and the
  shown window became `_NET_ACTIVE_WINDOW`; D-Bus `Activate(0,0)` gave the same
  toggle; D-BusMenu `GetLayout` on `/MenuBar`: ids 1 = "Show / Hide Window",
  2 = "Settings", 3 = "Quit"; Show/Hide and Quit events worked, Quit exited
  cleanly and deregistered the SNI item. (`show_menu_on_left_click(false)` is
  ignored by ksni; the host decides.)
- Hidden start / `--toggle`: `--hidden` starts unmapped (a 10×10 InputOnly
  placeholder exists; the real 2560×720 window is realized on first show); a
  second launch with `--toggle` shows it at default quake bounds; `--toggle`
  again hides it; bounds `{x:0,y:0,width:2560,height:720,scaleFactor:1.0}`
  persisted in config after show and after hide; clean quit + relaunch
  `--hidden` + `--toggle` landed at the saved bounds. Defaults: edge top,
  height 50%, monitor 2560×1440.
- Frameless/behaviour: `_MOTIF_WM_HINTS` decorations 0, no
  `_NET_FRAME_EXTENTS`, `_NET_WM_STATE_SKIP_TASKBAR`+`SKIP_PAGER`, fixed
  WM_NORMAL_HINTS, no `data-tauri-drag-region`/`startDragging` in `src/`;
  `.decorations(false)` / `.skip_taskbar(true)` / `.resizable(false)` in
  `src-tauri/src/lib.rs` (~L395-409).

**Slide animation finding (important):** `window::quake::slide` calls
`set_position` 9×/150 ms, but **Muffin clamps managed windows to the work
area**, so Y stayed 0 throughout show and hide (sampled with `xwininfo`
~10–25 ms; hide still unmaps after the loop, so the ~150 ms delay remains).
Control Xlib tests: a managed window asked for y=-200/-720 lands at y=0 and
y=1440 at the work-area bottom; same for dock/utility/notification/desktop
types; only an override-redirect window can move off-screen. So the #28
assumption "`set_position` works on X11" does not hold on Muffin (matches the
Electron slide not working for the user). Per user decision (2026-12-25:
minor, mid priority — don't implement now; defer or abandon) this is
**deferred to new issue #36** ("Linux: quake slide animation is clamped by
Muffin on X11 (slide does not animate)"), labels enhancement+linux, Backlog,
Size M, linked as a sub-issue of #23. #28 still delivers the working toggle;
#28 exit criteria no longer block on the slide. **Do not claim the slide
works.**

**Outcome:** accepted by the user 2026-12-25; committed and pushed on
`feature/linux-port` as `920d5c6` (merged from the evaluation branch
`feature/linux-port-muse-glimmer`, deleted; not merged to `main` per the
branch rule); #28 closed, board **Done**. Next: #29 clipboard/file-manager →
#30 packaging (needs rebrand #16); #33/#35 Linux UI bugs; #34 TBD; #36 slide
deferred. Known edges updated: powerline prompt glyphs rendering as
missing-font boxes in xterm is **expected** (the user's prompt and default
font settings, user-confirmed 2026-12-25), not a bug. GNOME still needs an
AppIndicator/KStatusNotifier extension for the tray (non-fatal by design).

---
## 2026-12-25 (Linux port) — backlog additions from the #27 retest; Windows-target pre-check

**Backlog (user requests; all captured on the board as Backlog):** **#33** Bug: Linux dropdowns are white with white text (`bug`, `linux`); **#34** Feature: allow disabling default detected shells (`enhancement`, general); **#35** Bug: Linux font size setting draws native number spinners (`bug`, `linux`). #33 and #35 were then linked as sub-issues of the Linux umbrella **#23** (they were the only `bug`+`linux` issues); #34 stays standalone. A comment on **#29** records that Linux file-manager entry points — "Open current path in Explorer" (`open_path_in_explorer`) and the editor's F15 "Open File location" (`reveal_file_in_explorer`) — plus platform-appropriate label wording ("Open in File Manager" / "Open Location") are already in #29's scope; no duplicate task.

**Windows-build pre-check (no Windows toolchain):** added the `x86_64-pc-windows-msvc` Rust target on the Linux box. From `src-tauri/`, `cargo check --target x86_64-pc-windows-msvc` compiles all Windows dependencies (tauri/wry/tao, portable-pty, plugins) and then stops in the app build script: `tauri-build` → `tauri-winres` looks for `llvm-rc`, which is not installed (and not part of the rustup llvm-tools component). A temporary copy of the tree with **only** the Windows icon/manifest resource step skipped (local env-gated `tauri-winres` override) passed `cargo check --target x86_64-pc-windows-msvc` and `--all-targets` (tests included) with no errors or warnings. No linker/resource-embedding step was exercised; the repo was untouched and the scratch copy removed. Windows build/test still to do — the target-gated dependencies mean the Windows dependency graph is unchanged. `llvm-tools` was added to the Linux toolchain (not needed for the successful check; `llvm-rc` is absent).

---
## 2026-12-25 (Linux port) — #27 shell detection, /proc cwd, POSIX path gates, Electron config migration (accepted, committed `8381baa`)

**Picked up #27** (board Backlog → In progress; branch `feature/linux-port`; work committed as `8381baa` after user acceptance). Delegated: `rust27` (`shells.rs`, `pty/peb_cwd.rs`, `pty/session.rs`, `commands/terminal.rs`, `config.rs`) and `frontend27` (`App.jsx`, `tabNaming`, `explorerPath` + tests, Vite/Vitest platform define) with disjoint scopes; read-only adversarial reviewer, 2 rounds; lead verified, built and live-tested the release app.

**What changed:**
- `shells.rs` — platform split, Windows byte-identical (cmd/powershell/wps/wsl, `where`, OSC 7 hooks, reserved ids). Unix: defaults `[bash, zsh, fish, sh]` (Electron `DEFAULT_SHELLS_UNIX`); `$SHELL` detected and put first — reuses a default definition only when that bare executable is on PATH, otherwise uses the exact `$SHELL` path (off-PATH `$SHELL` not replaced by an unresolvable bare name); `/etc/shells` extras appended after defaults (comments, blanks, relative entries, `nologin`/`false`, non-executables and duplicate ids filtered); existence = PATH scan for regular file with an execute bit (no `which` subprocess); `get()` default = detected `$SHELL` basename if available else first available (then first existing custom); reserved custom ids = defaults + every exposed built-in; `available_with_custom` never emits duplicate ids; `with_cwd_hook` is a no-op on Unix (OSC 7 hooks are Windows-only); `resolve_executable()` for the `SHELL` env. On this box available = `bash, sh, rbash, dash`; `$SHELL=/bin/bash` → default bash.
- `pty/peb_cwd.rs` — Unix `query_process_cwd` reads `/proc/<pid>/cwd`; non-UTF-8 → `None`; trailing ` (deleted)` stripped only when the literal path does not exist (a real directory named `x (deleted)` is preserved); every Unix shell is `/proc`-eligible. Windows PEB untouched.
- `pty/session.rs` — Unix inherited cwd goes straight to `cmd.cwd` (WSL `/`-skip is Windows-only); Unix sets `SHELL` to the selected shell's resolved absolute path before `shell.env` overrides; `TERM=xterm-256color` / `COLORTERM=truecolor` unchanged; `Terminal::cwd` docs updated (Windows PEB/OSC 7, Unix `/proc` with tracker fallback).
- `commands/terminal.rs` — `spawn_cwd_is_valid` on Unix = absolute existing directory; Windows WSL logic unchanged.
- `config.rs` — Electron migration source on Unix = `$XDG_CONFIG_HOME/flexclaude-terminal/config.json` when XDG is non-empty **and absolute**, else `$HOME/.config/flexclaude-terminal/config.json` (absolute HOME only); Windows `%APPDATA%` unchanged. Pure `migrate_from_path`: copies present `layout`/`shells` only, never bounds, preserves unrelated target keys, sets `migratedFrom`; logs `config: migrated layout/shells from <path>`; first-run migration marks dirty and wakes the writer so marker/layout persist without `flush`. **Hardened `flush()`/writer** (from review): both acquire `write_lock` before claiming `dirty` (lock order `write_lock → doc`), so a completed `flush()` guarantees all pending changes are on disk and waits out an in-flight writer write; writer drains and exits on channel disconnect. Tests are hermetic (`load_with_source` injection; seeded tests pre-seed the marker; final reads wait on content predicates, not a stale seed file).
- Renderer — `App.jsx` default-layout terminal no longer hardcodes `shellId: 'cmd'` (backend default; settings.defaultShell still overrides); `tabNaming.js` `SHELL_TAB_NAMES` += bash/zsh/fish/sh; `explorerPath.js` platform-aware `isExplorerOpenablePath(cwd, platform = currentPlatform())`: win32 accepts drive/UNC only (WSL POSIX stays hidden), non-Windows accepts absolute POSIX paths only (incl. `/`), relative/other-OS shapes rejected; `currentPlatform()` = Vite define `__APP_PLATFORM__ = process.platform` (vite + vitest configs) → `process.platform` → navigator; StatusBar/TerminalComponent comments updated, disabled tooltip is now "not available in the file manager" (visible label still "Explorer"). Decision/risk: `__APP_PLATFORM__` is the build host's OS, so bundle each OS natively (CI #30 matrix); a cross-OS-built renderer would mis-gate Windows drive paths vs POSIX.

**Tests:** 22 new Rust tests (99 → **121 passed**, 0 failed; full suite ×3 by implementer/reviewer/lead, isolated settings test 20/20; no leaked processes) covering Unix defaults/order, /etc/shells filter, PATH exec-bit scan, detected-shell ordering & off-PATH path, default selection, reserved ids, dedupe, no hooks, /proc cwd (+ deleted suffix + real `x (deleted)` dir), Linux spawn cwd/SHELL env/interactive `cd` via `/proc`/HOME default, cwd gates, migration merge/path resolution/first-run persistence. Frontend 9 new tests (341 → **350 passed**): Linux tab names, platform matrix for explorer gate. `cargo check --all-targets` clean; `npm run build` success → release binary + `FlexClaude Terminal_1.0.0_amd64.deb` (8.59 MiB).

**Review (read-only, 2 rounds):** round 1 — no production Blocker/Major; Blocker(test-only): `config::tests::settings_round_trip…` failed 10/10 isolated because the writer claimed `dirty` before `write_lock` and `flush()` returned early, so `wait_for_file` read the pre-seeded marker file (latent real race: exit flush could race an in-flight writer write) → fixed by claiming dirty under `write_lock` in both paths; minors: relative `XDG_CONFIG_HOME` accepted (fixed), `/proc` cwd deleted-suffix/non-UTF-8 fidelity (fixed), off-PATH `$SHELL` default substitution (fixed); nits accepted: Vite build-host platform assumption (documented; build per OS), Linux file-manager command still stub until #29, Windows cfg-audited only. Round 2: **PASS**, no new findings.

**Live verification (release binary, X11, configs backed up/restored):**
- Launch migrated the user's Electron config: log `config: migrated layout/shells from /home/chm/.config/flexclaude-terminal/config.json`; Tauri config got `migratedFrom: "flexclaude-terminal"`, 5 terminal tabs with `shellId: "bash"`, existing bounds/settings preserved; `.bak` kept. bash spawned (no "No valid shell configuration found"); prompt rendered.
- XTEST into the focused terminal: `touch /tmp/ft27live` created the file. `cd /tmp` → child `/proc/<pid>/cwd` = `/tmp`; status bar showed folder icon + `/tmp`. Ctrl+Shift+D split → new bash child with `/proc/<pid>/cwd` = `/tmp`; typing `touch ft27split` created `/tmp/ft27split`. Closing the window (wmctrl) left no bash children; config `terminalCwds` = `{terminal-4: /tmp, terminal-1774778216461: /tmp}`. Relaunch spawned both bash processes with cwd `/tmp` and did not re-migrate (marker persisted).
- Rebuilt after the review fixes and re-verified migration, bash spawn, close cleanup on the final binary (a second XTEST Return was flaky from desktop focus; the typed line echoed in the terminal — earlier full input/split/restart test stands). After tests: config.json/.bak restored to pre-test (`cmd`, no marker), terminal-history created during tests removed, Electron config untouched, no app/test/sleep processes left.

**Known edges:** Linux folder icon now appears for POSIX cwds, but clicking "Open current path in Explorer" / reveal-in-file-manager still returns the Windows-only stub error until **#29** (menu label still says Explorer). zsh/fish absent here; `/etc/shells` extras are dash/rbash. User's powerline prompt glyphs render as missing-font boxes in xterm (pre-existing font issue). `available()` is cached per process (`OnceLock`).

**Outcome:** user retested on Mint 27/X11 2026-12-25 — "All tests passed" (terminals spawn bash/sh/dash/rbash, `cd` status bar, split/new-tab cwd inheritance, restart retention, cleanup). Committed and pushed on `feature/linux-port` as `8381baa` (not merged to `main` per the branch rule); #27 closed, board **Done**; docs (`HANDOFF.md`, `PROGRESS.md`, `AGENTS.md`) included. Before committing, two backlog items from the acceptance test were captured on the board: **#33** Bug: Linux dropdowns are white with white text (`bug`, `linux`) and **#34** Feature: allow disabling default detected shells (`enhancement`) — both Backlog. Next: #28/#29 → #30 (schedule #33 with the Linux UI work).

---
## 2026-12-25 (Linux port) — #26 Unix PTY lifecycle + SessionReaper (accepted, committed 91e0f6d)

**Picked up #26** (board Backlog → In progress; branch `feature/linux-port`; work committed on the branch as `91e0f6d` after user acceptance). Lead investigated + coordinated; implementation delegated to two subagents with disjoint write scopes (`job.rs`/`lib.rs`/`state.rs`/`Cargo.*` vs `pty/session.rs`) against a fixed Job API, plus a read-only adversarial reviewer (two rounds). Lead verified the final tree independently.

**What changed:**
- `job.rs`: Unix `Job` is now the cooperative **SessionReaper**, replacing the inert stub (`#[cfg(not(windows))]`, `Arc<Shared>`-backed registry `session id (= setsid shell pid) -> /proc starttime`). `assign(pid)` verifies the pid is its own session leader and records the starttime (field 22); `kill_session(sid)` no-ops when unregistered, checks the pid-reuse guard (`/proc/<sid>/stat` exists with a different starttime → skip the whole session), scans `/proc/[0-9]*/stat` (parses after the LAST `)` so comm with spaces/parens is safe; field 6 == sid → `libc::kill(pid, SIGKILL)`, ignoring ESRCH/EPERM, never self/init), and does a **bounded 4-pass rescan** to catch a fork between scan and kill. Entries are removed only by `kill_all()` at app exit — natural shell exit and tab close keep them so background leftovers are swept at quit; the registry mutex is never held across scans/kills. `libc = "0.2"` added under `[target.'cfg(unix)'.dependencies]` (already locked at 0.2.191; Cargo.lock diff is one root-deps line). Windows `Job` unchanged.
- `lib.rs` / `state.rs`: exit paths `WindowEvent::Destroyed` (no windows) and `RunEvent::ExitRequested` do cwd capture → `terminals.close_all()` → `Job::kill_all()` → config flush; `RunEvent::Exit` also calls `close_all()` + sweep as last chance. Startup log: `job: Unix session reaper ready (cooperative /proc SIGKILL)`; Windows log/behaviour unchanged.
- `pty/session.rs`: Unix reader no longer uses portable-pty's blocking reader. It polls a `F_DUPFD_CLOEXEC` dup of the master fd plus a `UnixStream::pair` wakeup socket; the owner writes the wake when it stops (waiter's `ChildExited` after `wait()` **and** exit_code store, `Close`, or tx disconnect). **Master EOF/EIO only stops reading the master**; the wake is the exit trigger, so `exit_code` is always stored before the coalescer's exit event (fixes a pre-existing race where ~295/300 natural exits carried `None`). With the master still open at wake (a survivor holds the slave), the reader drains buffered output for at most **75 ms / 256 KiB**, then stops; a flooding survivor can no longer block the exit event. Survivors are not killed on shell exit. `Terminal::close` on Unix kills its own session via the reaper; portable-pty's SIGHUP killer is only a fallback when registration failed / no job. OSC 7 scanner, replay/reattach, base64 contract and coalescer unchanged; Windows reader/close paths unchanged (cfg-split).
- `TERM=xterm-256color`, `COLORTERM=truecolor` set before `shell.env` overrides. **Decision:** shells are interactive non-login (`-l` not added), matching Electron Linux `args: []`; the Linux shell list/detection is #27.

**Tests (+15 over the 84 baseline; 99 total, 0 failed):**
- `job.rs` (7): stat parsing incl. spaces/parens; assign rejects unreadable/non-session-leader pids; unregistered kill no-op; assign + `kill_session` kills shell and background job and keeps the entry; natural shell exit + `kill_all` sweeps the orphan and clears the registry; other sessions untouched; recycled-pid guard (simulated starttime mismatch) skips the whole session.
- `pty/session.rs` Unix (8): background job holding the tty → exit event fires, last output precedes exit, survivor still alive, `kill_all` reaps the session; SIGSTOPped job → `close` kills it; orphan swept by `kill_all`; `setsid` daemon survives `kill_session`/`kill_all` (test kills it); TERM/COLORTERM propagated; close without a job falls back to the portable-pty killer; flooding background job does not block the exit event; natural exit reports `Some(7)` with output `EXITING_7` before exit. Natural-exit tests also assert `Some(0)`.

**Verification (this machine, Linux Mint 27, X11):** `cargo check --all-targets` clean (0 warnings); `cargo test` **99 passed** (implementers ×3, reviewer, lead ×2; targeted reruns 3–5×); no leaked `sleep`/flooder/`setsid` processes; `npm run build` → release binary + `FlexClaude Terminal_1.0.0_amd64.deb` (8.57 MiB); release binary `--hidden` smoke-test starts alive, logs the reaper-ready line and creates the tray (user config backed up/restored; no app left running). Windows **not compiled** here (no Windows target installed) — manual cfg audit: Windows `Job` and Windows reader/close paths unchanged; all new symbols Unix-gated.

**Review (read-only subagent, 2 rounds):** round 1 verdict PASS with no blockers; findings: (Major) exit_code lost via the EIO race (fixed in a follow-up — above), (Minor) fork between scan and kill (fixed with bounded rescan), `RunEvent::Exit` skipped `close_all` (fixed), flooder-test memory growth (accepted, test-only), `/proc` tests gated `cfg(not(windows))` not Linux-only (accepted; targets are Linux+Windows), stale session module header (fixed). Round 2: PASS on all three follow-ups, no new blockers/majors.

**Documented cooperative limits:** cannot kill `setsid`/daemonized programs, cannot signal another user's process (`sudo` child; EPERM ignored), no sweep on app crash/force-kill (post-v1 systemd scope #31); a tree forking through all 4 passes can leave a child for the next sweep; post-wake output beyond the 75 ms / 256 KiB budget is dropped when a survivor floods the tty (exit event still fires). No live UI test of terminals yet — panes cannot spawn until #27.

**Outcome:** accepted by the user 2026-12-25 ("nothing to test for me then" — #26 is Rust-side; app end-to-end test comes with #27). Committed and pushed on `feature/linux-port` as `91e0f6d` (not merged to `main` per the branch rule); issue #26 closed and board **#26 Done**. Next: **#27** picked up in the same session/context.

---
## 2026-12-25 (Linux port) — Mint 27 upgrade, board restructure, Alt+` focus fix

**System upgrade:** Linux Mint 27 / Ubuntu 26.04. The dist-upgrade removed all the C `-dev` packages. After the user reinstalled them (`build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev librsvg2-dev patchelf`), `cargo check --all-targets`, `cargo test` (84 passed), `npm run build` and app startup all pass. (`soup-3.0`'s pkg-config name is `libsoup-3.0`.) The old `/tmp` appindicator workaround is gone; plain `npm run build` works now.

**Board restructure (user request):** #23 was the research item; it is now **"Linux port: full implementation"** (umbrella, labels `linux` + `enhancement`, In progress) with goal, sub-issue order, verified baseline, exit criteria and build prerequisites. The research deliverable moved to a new sub-issue **#32 "Research: Linux version of the app (single-codebase audit)"** — original research scope as body, the audit comment and the first-run Alt+` comment copied over, originals deleted from #23; #32 is linked as a sub-issue of #23 and closed (board: Done). The #23 audit comments are therefore now on #32.

**User test findings:** build/tests/startup OK; terminal panes fail with "No valid shell configuration found" — expected, that is #27. Alt+` showed the window but did not focus it; the tray Show/Hide was dead whenever the app was unfocused; Cinnamon's `<Alt>Above_Tab` was also dead while the app ran (the app's X grab owns Alt+`).

**Alt+` focus fix (qwen4 WIP, investigated and finished by a DeepSeek subagent):**
- Root cause: Mint 27's Muffin focus-stealing prevention denies tao's `set_focus` (`gtk_window_present_with_time(GDK_CURRENT_TIME)`); the window maps unfocused, gets `_NET_WM_STATE_DEMANDS_ATTENTION`, `WindowEvent::Focused` never fires, `state.focused` stays false, so later presses only retry the denied focus.
- Fix: new Linux-only `src-tauri/src/window/activate.rs` sends an EWMH `_NET_ACTIVE_WINDOW` ClientMessage to root with the **target XID in the event's window field** (not root), format 32, data `[2,0,0,0,0]` (pager source, CurrentTime), mask `0x180000`. Critical second layer: x11rb `send_event` + `flush` is fire-and-forget; closing the connection immediately lost the activation (2/8 in controlled tests) — a `GetInputFocus` round-trip after flush made it reliable (8/8). Wired into `window::quake::toggle` (visible-unfocused branch, slide show, after slide, plain fallback), the single-instance restore path and startup show (worker thread — the XID retry must not sleep on the main loop). Linux-only deps `gtk`/`gdkx11` 0.19 and `x11rb` 0.13 (all already in Cargo.lock; only three edges added to the app package).
- Verified: `cargo check --all-targets` clean, `cargo test` 84 passed, `npm run build` success (binary + deb), live on X11: hidden→show focuses (FOCUSED, no DEMANDS_ATTENTION), next press hides; visible/unfocused→focus then hides; `--toggle` toggles; normal startup focuses. No app left running; user config restored.
- Files (committed with the post-reboot layer as `be450a2`): `Cargo.toml`, `Cargo.lock`, `lib.rs`, `window/mod.rs`, `window/quake.rs`, new `window/activate.rs`. Windows paths unchanged (Linux-only deps/logic); Windows build not run here.

**Post-reboot retest (user: "hotkey only shows or focuses, never hides"; tray Show/Hide always works) — DeepSeek follow-up:**
- Reproduced from the user's real key presses via temporary focus/toggle/activation logging in the dev binary (XTest-only testing had missed it). Logs showed the window could be the X11 active window (`_NET_ACTIVE_WINDOW` = app) while `state.focused` was still false: after the EWMH activation at :44 the GTK `WindowEvent::Focused(true)` arrived at :47 (seconds late while the main loop was busy); presses in that gap took "visible but unfocused → focus" again. Also the end-of-slide second `activate()` made Muffin bounce focus (FocusOut + FocusIn) on an already-active window, and the animation thread cleared `animating` / activated / hid after its frame loop without re-checking the generation.
- Fix in `window/activate.rs` + `window/quake.rs`: (a) new `is_active(window)` reads `_NET_ACTIVE_WINDOW` from root X11 and the toggle decides hide vs focus from it on Linux (falling back to `state.focused`; non-Linux unchanged); (b) end-of-slide `activate()` only when the window is not already active; (c) generation re-check before clearing `animating` and before the post-loop activate/save/hide. Hypothesis ruled out: Cinnamon `<Alt>Above_Tab`/switch-group — with the app running the app's grab blocks the switcher (verified with screenshots and by triggering the switcher via XTest with the app stopped); focus changes in the user's session came from the user working in other windows (Strata/System Monitor/Vivaldi).
- Verified live on X11 (release binary + dev): hidden→show+focus, next press hides; visible/unfocused→focus, next press hides, including `state_focused=false` with `x_active=true` → hide; repeated cycles; `cargo test` 84 passed, `cargo check --all-targets` clean, `npm run build` succeeded (release binary + deb).
- **Accepted by the user after retest ("All works"); committed and pushed on `feature/linux-port` as `be450a2`.** #25 moved to Done and closed on the board (not merged to `main` per the branch rule); the Alt+` portion of #28 is delivered by this commit, #28 stays open for tray click / Wayland / bounds. Docs (`HANDOFF.md`, `PROGRESS.md`) committed with it.

**Environment note:** the earlier "Could not create GBM EGL display: EGL_NOT_INITIALIZED" was a **pending NVIDIA driver update**, not the app: the running kernel module was 595.112.07 while `nvidia-driver-620-open` (userspace 620.73.04) was installed; `nvidia-smi` failed with "Driver/library version mismatch". After the user's reboot the loaded module and userspace are both 620.73.04, `nvidia-smi` works, and the app starts without `WEBKIT_DISABLE_DMABUF_RENDERER`.

**Next:** #26 (Unix PTY lifecycle + SessionReaper), then #27 → (#28, #29) → #30.

---
## 2026-12-25 (Linux port) — #25 compile gate + shortcut reachability implemented (awaiting acceptance)

**Branch:** `feature/linux-port` — one branch for the whole Linux port at the user's request, so `main` stays free of Linux work (a Windows session on `main` never sees Linux next steps). The #23 audit docs were committed on this branch (`f288d1c`); `main` is unchanged at `f6545db`. At the user's request before a reboot, #25's code, docs and `tauri.linux.conf.json` were committed on the branch too; **#25 stays In review** pending the user's post-reboot test. The pre-existing `package.json` `allowScripts` change was committed separately.

**What changed (implementation by a qwen4 subagent, reviewed + verified here):**
- `job.rs`: Windows Job Object code kept byte-identical under `cfg(windows)`. Added an inert Unix `Job` stub (`create()` → Ok, `assign(pid)` no-op) until #26; the startup log says "inert Unix stub" instead of claiming KILL_ON_JOB_CLOSE.
- `pty/session.rs`: spawn's job assignment is cfg-split (Windows raw-handle path unchanged). Tests ported to bash: kill test (`bash -c "sleep 60"`), channel-swap test (`sleep 2; echo RACED`); the ConPTY reader-EOF test is Windows-gated and a Unix counterpart (`reader_ends_after_the_shell_exits_while_the_master_is_alive`) was added; the ignored `f16_live_*` cmd/WSL tests are Windows-gated.
- `lib.rs`: shortcut registration failure is **non-fatal on Linux** — WARN + `force_visible` (overrides `--hidden`); Windows keeps the fatal alert + exit(1). `--toggle` in the single-instance callback args now routes through `toggle_main_window` → `quake::toggle`; other second launches keep unminimize+show+focus. `#[allow(unused_mut)]` on `force_visible` for the Windows cfg arm.
- `pty/peb_cwd.rs`, `commands/files.rs`: pure Windows-path helpers compiled under `cfg(any(windows, test))`; the Windows backslash-path assertions moved into a `cfg(windows)` block, platform-neutral assertions kept. `shells.rs`: `CREATE_NO_WINDOW` cfg(windows).
- New `src-tauri/tauri.linux.conf.json`: `{"bundle":{"targets":["deb"]}}`; `tauri.conf.json` untouched (Windows keeps nsis).

**Verification (this machine, X11/Cinnamon, `DISPLAY=:0`):**
- `cargo check --all-targets` clean (0 warnings); `cargo test` **84 passed**; `tauri-plugin-pilot` builds on Linux.
- `npm run build` → release binary + `src-tauri/target/release/bundle/deb/FlexClaude Terminal_1.0.0_amd64.deb` (8.54 MiB).
- Live smoke: window 2560×720 renders (Monaco editors + flexlayout tabs); terminal pane shows the spawn-failure overlay "No valid shell configuration found" — expected, Linux shells are #27.
- Alt+`: with the key free, the Tauri X grab receives it and toggles (Map State IsViewable ↔ IsUnMapped, no WM-switcher interception); with another X client holding Alt+`, registration returns `HotKey already registered` and a `--hidden` launch still force-shows the window (WARN logged). Second launch `./flexclaude-terminal --toggle` toggled the window via the single-instance callback (D-Bus; args logged include argv[0]).
- Windows build **not** run here (no cross-compiler); Windows paths preserved by inspection — run `cargo build`/`cargo test` on Windows before merging.

**Build prerequisite discovered here:** Tauri CLI's Linux bundle step runs `pkg-config` for `ayatana-appindicator3-0.1` and panics "Can't detect any appindicator library" if `libayatana-appindicator3-dev` is missing. It is not installed on this box and sudo needs a password, so the build was verified by extracting the dev package's `.pc` files (plus `libayatana-indicator3-dev`, `libdbusmenu-glib-dev`, `libayatana-ido3-dev`) under `/tmp/flexterm-deps` and running `PKG_CONFIG_PATH=<root>/usr/lib/x86_64-linux-gnu/pkgconfig:<root>/usr/share/pkgconfig npm run build`. Installing `libayatana-appindicator3-dev` (apt pulls the three .pc deps) makes plain `npm run build` work. The other audit deps (`libxdo-dev`, `libssl-dev`, `librsvg2-dev`, `patchelf`) were not needed for cargo check/test/release or the deb bundle.

**#32 record (moved from #23):** first-run Alt+` behaviour — reported on #23, now in #32: Electron holding the key → registration fails, app stays reachable (WARN + force-show); key free → Tauri grab wins and toggles; no WM-switcher interception observed.

**Outcome:** #25 committed on `feature/linux-port` (not merged to `main`), In review pending the user's post-reboot test. Next is #26.

---
## 2026-12-24 (Linux port) — Linux compatibility audit (#23) handed over; sub-issues captured

Completed the **Linux single-codebase audit** for issue **#23** (Backlog → In progress at start, → **In review** on handover). Method: source reading + a critical review by a DeepSeek subagent (`deepseek-v4.1-flash`), its claims verified against code and this machine, over-reaches corrected. The audit was later moved to the research sub-issue **#32**; full findings/decisions live there (and #23 is now the implementation umbrella).

**Verdict:** the crate does **not** compile on Linux today; the hard part is the **Unix PTY lifecycle**, not the compile gate. ~10–20 focused working days for X11-first / degraded-Wayland; **#26 is the true unknown**.

**Key findings (verified; detail in #32):** ungated Windows-only `job.rs`/`state.rs`/`session.rs`/`lib.rs` block compilation; `tauri-plugin-pilot` 0.8.2 needs **Rust ≥ 1.95** (box has 1.93.1) — hard blocker; the PTY reader holds a **dup of the master**, so a background job holding the tty yields **no exit event** (dead tab + leaked reader), and portable-pty's Unix kill is **SIGHUP-to-shell only**; three **POSIX cwd gates** block every Linux path; `config.rs` migration **no-ops on Linux** (needs `%APPDATA%`) though `~/.config/flexclaude-terminal/config.json` holds real data; tray needs Tauri **`linux-ksni`**; `App.jsx` hard-codes `shellId:'cmd'`.

**Decisions (user):** X11-first, **Wayland deferred** (cheap refusal gate; full Wayland post-v1). Keep **`Alt+\``** with **non-fatal + force-show** on registration failure. Cooperative **Unix `SessionReaper`** (session-group SIGKILL, pid-reuse guards, wakeup-pipe reader exit, app-exit sweep); **no systemd wrapper in v1**. cwd = **`/proc/<pid>/cwd`**. **deb primary** packaging; Ubuntu 24.04 CI; **rebrand #16 before packaging**. TERM `xterm-256color`.

**Board work:** created `linux` label (my call, reversible, flagged). Created sub-issues **#25–#30** (compile gate+reachability M · PTY/reaper M · shells//proc-cwd/migration M · X11 UX+tray+Wayland M · clipboard+files S · packaging+CI M) + post-v1 follow-up **#31** (systemd scope, M, unscheduled); all **Backlog + sized**; **#25–#30 linked as sub-issues of #23**. Order #25→#26→#27→(#28,#29)→#30 (#30 also needs #16).

**Outcome:** #23 handed over (In review). Docs updated; **nothing committed** (commit-after-acceptance). Pre-existing uncommitted `package.json` `allowScripts` change left as-is. **Development to run from dedicated clear sessions starting with #25** — not started here.

---
## 2026-12-24 (board + docs) — GitHub Projects board migration; docs de-bloated

Migrated the whole backlog to a **GitHub Projects board** ("FlexTerminal
project", project #3, private) at
https://github.com/users/chm-dev/projects/3, backed by issues in
`chm-dev/FlexClaude2_Tauri`. Created 15 issues (#1–#15): Bug 13 + Features
1–14, all added to the board, sized (XS/S/M/L = complexity), Status=Backlog
except **#6** (Feature 5, Monaco hotkeys) = **Blocked** on a user decision.
Labels: `bug` on #1; `enhancement` on all features; `research` on #2 (F1) and
#7 (F6). Board fields: **Status** (Backlog/Ready/In progress/Blocked/In review/
Done) drives the workflow; **Size** = complexity grade; Priority/Estimate/dates
unused.

Workflow folded into `AGENTS.md` § "Board workflow": no PRs (direct merges to
`main` after user tests); execution mode by Size (XS→main, S→shared
`batch/<slug>` branch handed over in bulk, M→dedicated branch one at a time,
L→dedicated branch iterative and **can be rejected before merge**); lifecycle
Backlog→In progress→In review→Done with Blocked for gates; commit only after
user acceptance. Issues automation (auto-add) skipped per user.

Docs de-bloated for lean initial ingestion: `BACKLOG.md` reduced to a pointer
to the board; `HANDOFF.md` slimmed to a minimal health snapshot (task state
lives on the board); `AGENTS.md` gained the Board workflow + Deferred & parked
sections and an updated Documents table (added `OPTIMIZATIONS.md`); the known
rough edges moved out of always-ingested docs into this file; `PROGRESS.md`
condensed from ~4,978 lines to a lean searchable reference. Nothing committed
yet — awaiting user acceptance.

---
## 2026-12-24 (backlog addendum 3) — Features 13–14: top-bar auto-hide + keyboard navigation
Docs only. Captured #13 top-bar auto-hide (default 4 s, configurable) and #14 top-bar keyboard navigation (Tab/arrows/Enter).

---
## 2026-12-24 (backlog addendum 2) — Feature 12: bookmarks/favorites captured
Docs only. Captured #12: bookmark terminal paths + editor files via a shared Bookmarks/Favorites component (star add, view/edit, `1:`–`0:` quick slots, Recents).

---
## 2026-12-24 (backlog addendum) — Bug 13 + features 8–11 captured
Docs only. Captured bug 13 (resizing the layout loses focus) + features #8–#11.

---
## 2026-12-24 (merge) — `fix/backlog-bugs` fast-forwarded into `main`
`fix/backlog-bugs` fast-forwarded into `main` (to `9473b89`) and pushed.

---
## 2026-12-24 (acceptance) — Bugs 11 & 12 accepted and committed
Bugs 11 & 12 accepted and committed (`30316b1`, `796054f`); 341 tests pass.

---
## 2026-12-24 (docs) — Docs cleanup + new feature backlog (surface research only)
AGENTS.md trimmed 168→116 lines; DEBUGGING.md created; feature backlog #3–#7 captured.

---
## 2026-12-24 (follow-up) — Bugs 11 & 12: undo-after-launch clears editor; status-bar dirty dot sticks
Fixed undo-after-launch clearing the editor (Monaco 4.7.0 undo bug, editorLoading.js) and the status-bar dirty dot sticking.

---
## 2026-12-24 — Backlog bugs 6–10: focus on maximize, split guard, file-backed editor language
Fixed backlog bugs 6–10: focus-on-maximize, split guard, file-backed editor language.

---
## 2026-12-23 — Terminal scrollbar: variable-driven inset, focus-outline clearance, focused-only
Terminal scrollbar made variable-driven inset with focus-outline clearance, focused-only; bug 2 accepted.

---
## 2026-12-23 — Bug 2 terminal padding rework: unpadded xterm host
Bug 2 (terminal padding) reworked — FitAddon root cause, unpadded xterm host.

---
## 2026-12-23 — User re-test: bug 2 (terminal padding) still broken; bugs 1/3/4/5 accepted
User re-tested: bug 2 (terminal padding) still broken; bugs 1/3/4/5 accepted.

---
## 2026-12-23 — Backlog bug verification (bugs 1–5 vs current code)
Verified backlog bugs 1–5 against current code; 255 tests pass.

---
## 2026-12-23 — Bugs/features backlog created (`BACKLOG.md`)
Created `BACKLOG.md` to hold the bugs/features backlog.

---
## 2026-12-23 — Open-in-Explorer live re-check + porting plan archived
Live re-check of open-in-Explorer; porting plan archived.

---
## 2026-12-23 — Terminal cwd retained across app restarts (F24)
Terminal cwd retained across app restarts (F24); cargo 85 / npm 243 tests.

---
## 2026-12-23 — Status bar: editor file path, folder icon, dirty dot
Status bar shows editor file path, folder icon, and dirty dot.

---
## 2026-12-23 — Status-bar pwd displays Windows paths with backslashes
Status-bar pwd displays Windows paths with backslashes (display-only, platform-neutral).

---
## 2026-12-22 (23:56) — Open-in-Explorer opened Documents: forward-slash paths
Open-in-Explorer opened Documents for forward-slash paths — Explorer's parser ignores quoted forward-slash params. Fixed by normalising `/`→`\`.

---
## 2026-12-22 — Open current path in Explorer (terminal context menu + status bar)
Added "Open current path in Explorer" (terminal context menu + status-bar folder icon).

---
## 2026-12-22 — PEB cwd fallback for cmd and bash.exe (Clink-proof)
PEB cwd fallback for cmd and bash.exe (Clink-proof).

---
## 2026-12-22 — F17 first slice: one-line status bar with focused terminal's pwd
F17 first slice — one-line status bar with the focused terminal's pwd.

---
## 2026-12-22 — cmd status-bar blank: confirmed Clink under ConPTY (not the bar)
cmd status-bar blank confirmed as Clink under ConPTY (not the bar).

---
## 2026-12-22 — git-bash pwd tracing: none today; PEB poll is the viable route
git-bash pwd tracing — none today; PEB poll is the viable route.

---
## 2026-12-22 — Old pwd-tracing implementation found and assessed (no code change)
Assessed the old manyterm pwd-tracing (pid-cwd/PEB); not viable as a replacement, viable as a cmd-only fallback. No code change.

---
## 2026-12-22 — Floating top-bar buttons aligned on one height
Floating top-bar buttons aligned on one height.

---
## 2026-12-20 — In-memory editors no longer show the dirty dot after a restart
In-memory editors no longer show the dirty dot after a restart; 230 tests.

---
## 2026-12-20 — Floating rounded center top bar (branch `feat/floating-topbar`)
Floating rounded center top bar (branch `feat/floating-topbar`); 227 tests.

---
## 2026-12-19 — Optimization audit recorded (proposal only, nothing implemented)
Optimization audit recorded (proposal only); 6 ranked candidates in OPTIMIZATIONS.md.

---
## 2026-12-19 — Optimizations #1–#5 implemented (proposal in `OPTIMIZATIONS.md`)
Implemented optimizations #1–#5 (per-id terminal-data dispatch, OSC 7 fast path, spreadsheet dedupe cache, coalescer ownership).

---
## 2026-12-18 — Quit added to the command palette
Quit added to the command palette.

---
## 2026-12-18 — Launch focus no longer lost when the only component is an editor
Launch focus no longer lost when the only component is an editor (rAF poll, 5 s budget).

---
## 2026-12-18 — Closing the last tab of a tabset no longer loses focus
Closing the last tab of a tabset no longer loses focus (fallback to nearest surviving sibling tabset).

---
## 2026-12-18 — Removed leftover diagnostics from the right-click-exit investigation
Removed leftover diagnostics from the right-click-exit investigation.

---
## 2026-12-18 — Positional native file drop: drop zones + splits via FlexLayout's drag engine
Positional native file drop — drop zones + splits via FlexLayout's drag engine.

---
## 2026-12-18 — Native Tauri drag-and-drop: dropped files get a real path ("Open File location")
Native Tauri drag-and-drop — dropped files get a real path ("Open File location"); removed the HTML5 file-drop path.

---
## 2026-12-18 — File-drop editor: dirty ●, close-confirm and Save now work for dropped files
File-drop editor: dirty ●, close-confirm and Save now work for dropped files (seed baseline post-mount, open dirty gate).

---
## 2026-12-18 — File-drop editor: sidestep the empty `text/uri-list` — read the file's bytes from the FileList
File-drop editor: sidestep the empty `text/uri-list` — read the file's bytes from the FileList; 206 tests.

---
## 2026-12-18 — File-drop editor: dragging a text file from Explorer opens it in an editor tab
Dragging a text file from Explorer opens it in an editor tab.

---
## 2026-12-18 — Top-bar focus restore: closing the bar returns focus to the component in use
Top-bar focus restore — closing the bar returns focus to the component in use (focusin tracking, isReady-flip fix).

---
## 2026-12-17 — Editor right-click context menu gains the fab-menu options
Editor right-click context menu gains the fab-menu options.

---
## 2026-12-17 — Editor tabs show an unsaved-changes star + prompt before closing
Editor tabs show an unsaved-changes star (blue ●) + prompt before closing; file-backed only.

---
## 2026-12-17 — App launch now focuses the first visible component
App launch now focuses the first visible component.

---
## 2026-12-17 — Clicking a tab now focuses the component inside it
Clicking a tab now focuses the component inside it.

---
## 2026-12-17 — Closing a tab now focuses the tab revealed in its place
Closing a tab now focuses the tab revealed in its place (closeFocus.js, capture before delete); 122 tests.

---
## 2026-12-17 — Ctrl+Tab now focuses the component on the target tab
Ctrl+Tab now focuses the component on the target tab.

---
## 2026-12-17 — Bug fixes: new-tab targeting after keyboard focus (A) + top-bar close after chord (B)
Bug fixes — new-tab targeting after keyboard focus (A: sync active tabset with focus) + top-bar close after chord (B).

---
## 2026-12-17 — F20: chord-style shortcuts while the top bar is focused
F20 — chord-style shortcuts while the top bar is focused.

---
## 2026-12-17 — F23: tab navigation within the focused layout part (tabset)
F23 — tab navigation within the focused layout part (tabset).

---
## 2026-12-17 — F16: pwd (cwd) tracing across all known shells
F16 — pwd (cwd) tracing across all known shells (OSC 7 hooks + PEB fallback).

---
## 2026-12-17 — F14: modified-file protection in the editor (external-change detection)
F14 — modified-file protection in the editor (external-change detection via mtime polling).

---
## 2026-12-17 — Batch 2, part 2: F15 (Open File location) + F18 feasibility
Batch 2 part 2 — F15 (Open File location) + F18 feasibility; cargo 70.

---
## 2026-12-17 — Batch 2, part 1: F13 + F19 + F21 + F22 (renderer only)
Batch 2 part 1 — F13 (rename disabled for file-backed) + F19 (SPLIT button removed) + F21 (focus once initialized) + F22 (layout-derived numbering).

---
## 2026-12-17 — feature backlog for next dev sessions (docs only)
Feature backlog for next dev sessions (docs only).

---
## 2026-12-14 — terminal 3px inset + flexlayout panel-bg fix
Terminal 3px inset + flexlayout panel-bg fix.

---
## 2026-12-14 — theme: unified panel chrome (`--panel-bg`), top bar bg
Theme — unified panel chrome (`--panel-bg`), top bar bg.

---
## 2026-12-14 — terminal wrapper padding zeroed
Terminal wrapper padding zeroed.

---
## 2026-12-14 — top bar: minimize/maximize buttons removed, cog 2x
Top bar — minimize/maximize buttons removed, cog 2x.

---
## 2026-12-14 — quake-height shortcut default direction inverted
Quake-height shortcut default direction inverted.

---
## 2026-12-14 — Shortcut cleanup + quake-height resize + unified tab naming
Shortcut cleanup + quake-height resize + unified tab naming.

---
## 2026-12-14 — Editor Save/Open fix (`4815283`) + split shell inheritance (`ba9f29e`)
Editor Save/Open fix (`4815283`) + split shell inheritance (`ba9f29e`).

---
## 2026-12-14 — `npm run build` failure: corrupt 0-byte release artifact (no code change)
`npm run build` failure — corrupt 0-byte release artifact (time .rmeta); fixed with `cargo clean -p time --profile release`. No code change.

---
## 2026-12-14 — Batch 2 complete: F1, F3–F12, user features, deps, P2/P4–P10
Batch 2 complete — F1, F3–F12, user features, deps, P2/P4–P10. Roadmap finished; one commit each.

---
## 2026-12-14 — Batch 1 implemented: F2, P1, P3, F6 (one commit each)
Batch 1 implemented — F2, P1, P3, F6 (one commit each).

---
## 2026-12-14 — Post-M6 roadmap agreed; branch created; HANDOFF rewritten
Post-M6 roadmap agreed; branch created; HANDOFF rewritten.

---
## 2026-12-14 — Spreadsheet canvas: black → mid-gray background
Spreadsheet canvas — black → mid-gray background.

---
## 2026-12-13 — M6 cutover: Electron-era leftovers deleted (staged, uncommitted)
M6 cutover — Electron-era leftovers deleted (staged, uncommitted).

---
## 2026-12-13 — Settings bugfixes: font-size input sync + default-shell drag path (uncommitted)
Settings bugfixes — font-size input sync (FontSizeInput) + default-shell drag path; live-verified.

---
Release builds rendered editor tabs as "Error rendering component" with
`SyntaxError: Unexpected token '<'`: an interrupted build left a 0-byte entry
in tauri-codegen's content-hashed brotli asset cache, which its exists-guard
never rewrites — so the chunk failed to decompress and Tauri served the
index.html fallback for a .js URL. `src-tauri/build.rs` now self-heals by
deleting 0-byte cache entries before codegen; release build rebuilt and
verified (editors + terminal live, `cargo test` 34/34).

---
## 2026-12-13 — After-M6 backlog implemented: quake slide, settings, shortcut rebinding (uncommitted)
After-M6 backlog implemented — quake slide, settings, shortcut rebinding; cargo 34/34; design decisions recorded as D23 (settings) and D24.

---
## 2026-12-13 — Parity dropped (D22): five improvements, all live-verified (uncommitted)
Parity dropped (D22) — five improvements, all live-verified.

---
## 2026-12-13 — M3: Quake hardening and lifecycle — complete (uncommitted)
M3 — Quake hardening and lifecycle complete. Durable decision: shortcut
registration failure is now **fatal** (alert + exit 1 before the window is
built), superseding plan §2.4 / M3.5; `--hidden` start.

---
## 2026-12-12 — Scrollback: v3 plain-text restore, 800-line cap, finalized
Scrollback — v3 plain-text restore, 800-line cap, finalized.

---
## 2026-12-12 — Scrollback: restore ordering + dead-space elimination
Scrollback — restore ordering + dead-space elimination.

---
## 2026-12-12 — Scrollback: wipe fixes, colored storage (v2), literal-SGR fossil bug
Scrollback — wipe fixes, colored storage (v2), literal-SGR fossil bug (root cause: `0m` terminated the CSI).

---
## 2026-12-12 — Terminal scrollback persistence across restarts
Terminal scrollback persistence across restarts (localStorage, alive terminals only).

---
## 2026-12-12 — M2: IPC completeness (accepted)
M2 — IPC completeness (accepted); cargo 8/8.

---
## 2026-12-12 — M1 acceptance evidence
M1 acceptance evidence.

---
## 2026-12-12 — Window made immovable & unresizable
Window made immovable & unresizable — removed drag regions, Win+Up blocked via subclass.

---
## 2026-12-12 — Terminal search (Monaco-style find widget)
Terminal search — Monaco-style find widget (Ctrl+F, @xterm/addon-search 0.15.0).

---
## 2026-12-12 — Self-contained builds verified
Self-contained builds verified (~12.5 MB exe + NSIS installer); custom-protocol feature.

---
## 2026-12-10 (evening) — Performance: the PTY data path
Performance — PTY data path fixed: coalescer flushes immediately (no idle
gate), base64 `Channel<String>` transport decoded with `Uint8Array.fromBase64`.

---
## 2026-12-10 — tauri-pilot wired up
tauri-pilot wired up (debug-only named pipe; CLI drives the app: snapshot, click, fill, drag, eval, ipc, logs, assert, mcp).

---
## 2026-12-10 — Before you test: one hotkey conflict
Before you test — one hotkey conflict: the Electron app owns Alt+`.

---
## Findings worth keeping
- **Vite must not watch `src-tauri/target`.** Add it to
  `server.fs.allow`/`watch.ignored`. Otherwise every Rust build's artifact
  writes trigger a Vite rescan of the whole target tree; a release build makes
  Vite's watcher die on `EBUSY`/`ENOSPC` and the dev server stops serving HMR
  (page keeps the stale bundle). Symptom: edits "don't take effect" until you
  restart `npm run dev`.
- **`data-tauri-drag-region` needs no Rust code.** Tauri's core webview
  injection handles it; the only Rust side is the
  `core:window:allow-start-dragging` capability permission.
  `-webkit-app-region: drag` is unreliable on Windows WebView2 — use the data
  attribute.
- **Dropping the master is what gives the reader its EOF.** ConPTY does not
  signal shell exit on its own. Sequence that works: waiter thread `wait()` →
  drop master → drain reader to EOF → send exit. Last output can arrive after
  `wait()` returns.
- **Tauri does not end the process when the last window is destroyed on
  Windows.** The runloop keeps going; a window close leaves the app running.
  Call `app.process_exit()` (or `std::process::exit`) when the last window
  closes.
- **A hard `Stop-Process` on the app leaves no orphans.** Unlike a graceful
  close, killing the process tree directly cleans up child conhost/ConPTY
  processes.
- **The dev server only survives a crashed rebuild if Vite ignores
  `src-tauri/target`.** Same root cause as the first bullet.
- **`custom-protocol` is not a default feature of tauri 2.13.** Without it,
  `tauri-macros` treats every build as dev, embeds no frontend, and navigates
  to `build.devUrl` → blank window when Vite is not running. Build shippable
  binaries with `npm run build` or `cargo build --release --features
  tauri/custom-protocol` (the feature lives on the `tauri` package; bare
  `--features custom-protocol` fails). Never hardcode it in Cargo.toml.
- **Command argument names are camelCase on the JS side by default.** Tauri
  converts Rust `snake_case` command args to camelCase in the JS invoke.
- **`app.windows` in `tauri.conf.json` is `#[serde(default)]`.** An empty or
  missing `app.windows` array is valid; windows can be created at runtime.

---
## Decisions taken since the plan was written
1. **The port is complete; the app has moved beyond the Electron source.** New
   features are designed here, not ported. (Plan §0/§1.)
2. **Alt+Shift+` (reset bounds) is dropped from scope entirely.**
3. **Opaque window, no acrylic or Mica** — carried from before, so
   `transparent:false`, `shadow:false`, `backgroundColor:#1a181a`. If the
   missing drop shadow bothers you, `.shadow(false)` in `lib.rs` is the one
   line to delete.
4. **Terminal scrollback persists across restarts via localStorage**, for
   *alive* terminals only — the entry is removed when the tab is closed.
   Renderer-only, no Rust changes. *(Superseded 2026-12-12: the
   `--- previous session ---` marker was removed at the user's request and the
   v2 colored-run storage retired — v3 is plain text capped at 800 lines; see
   the top entry.)*
5. **Alt+Space → system menu is left working** (see "Window made immovable"
   above for the full rationale).

Two implementation decisions I took, both recorded in the plan:

* `create_terminal` is **synchronous**, not `#[tauri::command(async)]` as
  plan §2.3 suggested. Electron resolves `create-terminal` only after the spawn
  succeeds, and the renderer awaits it before writing to the terminal; making
  it async would race the first write.
* The PTY reader thread owns the **exit sequence** (waiter → drop master →
  drain → exit), per the portable-pty pitfall, not the command handler.

---
## Git history notes
* Before M2, everything was committed and the tree was clean; `NEXT_SESSION_PROMPT.md`
  was the only untracked file.
* The port lives on `main`; feature work used `batch/<slug>` and `fix/<slug>`
  branches merged back after user acceptance.
* Commits are the user's (AGENTS.md).

---
## Known rough edges (caveats, as of 2026-12-24)

Expected behavior that can look like bugs — mostly historical; verify against
current code before treating any of these as a defect.

- **F24 (cwd retention):** `taskkill /F` never runs exit handlers, so that
  session's cwds aren't captured; only each tabset's selected tab is mounted, so
  unselected tabs restore in home until selected once.
- **F16 (pwd tracing):** pwsh/wps/WSL via OSC 7; cmd and `bash.exe` custom
  shells via the PEB fallback; non-bash custom shells report no cwd.
- **File-backed editor:** language resolved at tab mount (changing language
  never touches the buffer); restored tabs show "Loading <file>…" during the
  initial disk read.
- **Status bar:** follows the active tabset's selected component (not DOM focus
  in modals/top bar); dirty dot is editor-only.
- **File drop:** multi-file drop opens only the first path; positional drop
  leans on FlexLayout internals (`DragDrop.instance._onDragCancel()`).
- **tauri-pilot:** `ipc save_settings`/`save_shells` don't update the running
  app's React state — backend changes need a restart.
- **Top bar / window:** top bar hidden by default (Ctrl+T), floats over the tab
  row; window immovable by design; a restored terminal's viewport is blank by
  design.
- **User config:** defaultShell powershell, font 14, openCommandPalette f1.
- **Dev loop:** launch only via `npm run dev`; killing the app exits `tauri dev`
  (expected); debounced saves lose ≤ ~250 ms on abrupt kill (accepted).
