# #51 — Questions log

No open questions. One clarification was received and is recorded here
so the decision trail is explicit.

## Q1 — Lead → glimmer (2026-12-25)

> User clarification: they meant upgrading Electron from the working old
> 28.3.3 to the latest stable, for a fair new-Tauri vs new-Electron
> comparison. Target-version recommendation should still be the current
> supported stable and price the 28 → target upgrade; the Electron lab
> will use the target stable if the upgrade is reasonable and fall back
> to working Electron 28.3.3 if the upgrade is non-trivial, recording
> the breakage cost. No change to the #51 deliverable.

**Answer / action:** Accepted. `51-upgrade-path.md` recommends
`electron@45.8.2` (current supported stable) and prices 28.3.3 → 45.8.2,
with 44.13.3 as a second fallback and 28.3.3 as the working fallback.
The fallback decision itself is left to the Electron lab (per the
clarification); this document does not pre-judge it. No further
clarification was needed — all version/package facts were verified
directly from the npm registry and primary Electron docs (see the
Sources section of `51-upgrade-path.md`).
