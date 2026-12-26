# Continuous integration — `.github/workflows/ci.yml`

GitHub Actions workflow for FlexTerm. It runs the same test and build
commands on Windows and Linux and uploads the resulting installers as
workflow artifacts. Packaging details for the Linux bundles live in
[docs/linux.md](linux.md).

> **Status (2026-12-25): CI is green on both OSes.** Runs `51791206245`,
> `51792581043` and `51820703726` on `feature/linux-port` all passed:
> `ubuntu-24.04` (Node 24, Rust 1.95.0; `.deb` + AppImage artifacts) and
> `windows-latest` (Windows tests + NSIS build). The first two runs
> surfaced two Windows-only test defects, fixed in `f0b7d1c` and
> `60d5786`. The CI-built Linux binaries' highest referenced glibc is
> `GLIBC_2.39` (verified with `objdump -T` on the run `51791206245`
> artifacts). A **local** Windows run/install has still not been done —
> that remains a #43 item, and the Windows build must be performed from
> this branch before merging to `main`.

## Triggers and permissions

- `push` — all branches.
- `pull_request`.
- `workflow_dispatch` — manual runs from the Actions tab.
- `permissions: contents: read` (the minimum needed for checkout).
- `concurrency` is keyed on the workflow + ref with
  `cancel-in-progress: true`, so a newer push supersedes an in-flight
  run of the same ref.

## Matrix

A single `build-and-test` job runs with `fail-fast: false` over:

| `runs-on` | Why |
|---|---|
| `windows-latest` | Windows tests + NSIS installer. |
| `ubuntu-24.04` | Linux tests + `.deb` / AppImage. **Pinned explicitly** — see [glibc baseline](#glibc-baseline). `ubuntu-latest` is never used, because its glibc moves with each runner image update. |

## Steps (both OSes, in order)

1. `actions/checkout@v7`.
2. `actions/setup-node@v7` — Node.js `24` (latest 24.x), with the npm
   cache keyed on `package-lock.json`.

The `actions/*` `@v7` majors are the Node 24 releases of these actions
(Node 20 was retired from Actions runners on 2026-09-23; the earlier
`@v4` majors still run, but only under Node 24 with deprecation
warnings).
3. `dtolnay/rust-toolchain@master` with `toolchain: "1.95.0"`. The
   explicit input form requires `@master`: per the action's README, the
   `@rev` (e.g. `@stable`, `@1.95.0`) selects the toolchain only when no
   input is given. `@stable` is a branch, not a tag.
4. `Swatinem/rust-cache@v2` with `workspaces: src-tauri -> target` —
   caches `~/.cargo` plus `src-tauri/target`, keyed on the
   `src-tauri` workspace. The `workspaces` input is required here: the
   Cargo project lives in `src-tauri/`, not the repo root, so the
   action's default (`. -> target`) would cache a nonexistent `./target`
   and only `~/.cargo` would be cached.
5. Print `node --version`, `npm --version`, `rustc --version`, and
   `cargo --version` (plus `ldd --version` on Linux, in the step below)
   so a run log shows exactly what built it.
6. **Linux only:** `sudo apt-get update`, then
   `apt-get install -y --no-install-recommends` of
   `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
   libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
   librsvg2-dev patchelf`, then `ldd --version | head -n 1`.
   `libfuse2` is deliberately **omitted**: it is only needed to *run* an
   AppImage directly (FUSE mount), not to build one — the bundler runs
   with `APPIMAGE_EXTRACT_AND_RUN=1`. See
   [docs/linux.md](linux.md#host-dependencies).
7. `npm ci`.
8. `npm test` (Vitest).
9. `cargo test --manifest-path src-tauri/Cargo.toml --locked`.
10. `cargo check --manifest-path src-tauri/Cargo.toml --all-targets --locked`.
11. `npm run build` (Vite frontend + Tauri release build + bundles).
12. Upload artifacts (below).

The same `npm test` / `cargo test` / `cargo check` / `npm run build`
commands run on both OSes; only the dependency-install and upload
steps are OS-specific.

## Artifacts

Uploaded with `actions/upload-artifact@v7` and
`if-no-files-found: error`, so a run fails rather than silently
succeeding with a missing bundle. Each OS has its own step, so a path
list can never pick up the other OS's files:

| Job | Artifact name | Paths |
|---|---|---|
| `ubuntu-24.04` | `flexterm-linux-ubuntu-24.04` | `src-tauri/target/release/bundle/deb/*.deb` and `src-tauri/target/release/bundle/appimage/*.AppImage` |
| `windows-latest` | `flexterm-windows-nsis` | `src-tauri/target/release/bundle/nsis/*.exe` |

The main `src-tauri/tauri.conf.json` targets `["nsis"]`; the Linux
targets (`deb`, `appimage`) come from `src-tauri/tauri.linux.conf.json`,
merged only on Linux. At version 1.0.0 the expected files are
`FlexTerm_1.0.0_amd64.deb`, `FlexTerm_1.0.0_amd64.AppImage`, and an
NSIS `.exe` under `bundle/nsis/`.

## Rust pin

Three layers, kept distinct:

- **CI: Rust 1.95.0 exactly** (see step 3 above). This is the version
  that must build the project in CI.
- **Cargo: `rust-version = "1.95"`** in `src-tauri/Cargo.toml`
  `[package]`. This is a floor for `cargo` to enforce, not a toolchain
  switch: it does not install or select a toolchain.
- **Dependency floor: 1.92.** The locked Tauri 2.13.1 stack
  (tauri / tauri-build / tauri-utils / wry / tao) declares MSRV 1.92,
  so 1.95 is the first stable release with headroom above the
  dependencies' minimum.

There is deliberately **no root `rust-toolchain.toml`**: that file would
force every local build onto 1.95.0, including on machines whose
stable toolchain is newer. Local builds stay on the machine's default
stable; CI pins 1.95.0 explicitly. Verified locally: `rustup toolchain
install 1.95.0 --profile minimal` followed by
`CARGO_TARGET_DIR=/tmp/rust195-target cargo +1.95.0 check
--manifest-path src-tauri/Cargo.toml --all-targets --locked` passed
(also re-run after adding `rust-version`; see below).

## glibc baseline

The Linux CI runner is pinned to `ubuntu-24.04`, whose glibc is
**2.39**. Rust links dynamically against the runner's glibc, so the
`.deb` and AppImage produced by CI require glibc ≥ 2.39 on the host:

- **Supported:** Ubuntu 24.04 and newer — including Ubuntu 26.04 and
  Linux Mint 22.3+ (Mint 27 included).
- **Not supported:** Ubuntu 22.04 (glibc 2.35) or Linux Mint 21 —
  the bundles will fail to start there with a missing-symbol / wrong
  glibc error.

The AppImage bundles its own WebKitGTK/GTK runtime but still takes
glibc and base system libraries from the host (see
[docs/linux.md](linux.md#host-dependencies)); pinning the runner pins
that floor for both bundles.

### Changing the baseline

Lowering the floor requires building on an older glibc, not just
renaming the runner. Options, in order of preference:

1. Build the Linux job inside an older container, e.g.
   `container: ubuntu:24.04` (or an older tag such as `ubuntu:22.04`)
   on a newer runner — but re-validate the `apt` package list first:
   package names / availability differ between releases, and the
   container has no `sudo` (drop it from the install step).
2. Switch `runs-on` to an older hosted image (e.g. `ubuntu-22.04`,
   glibc 2.35) and re-validate the dependency list and bundle output.

Either change must be documented here and re-verified by a green run;
do not claim a lower baseline from an un-run workflow edit.

### Local builds are not CI builds

The development machine (Linux Mint 27) has glibc **2.43** (verified
with `ldd --version`). A bundle built there is *not* guaranteed to
match the CI baseline: the host glibc is newer than 2.39, and whether
the resulting binary actually needs it depends on which glibc symbols
the linked code references — it cannot be assumed either way from the
host version alone. (For this checkout the locally built binary was
checked with `objdump -T` and its highest referenced version was
`GLIBC_2.39`, but that is an observation about that build, not a
guarantee.) Use the CI artifacts — or a build inside an Ubuntu 24.04
container — for anything meant to ship to Ubuntu 24.04 / Mint 22.3,
and verify the floor of any local build with
`objdump -T <binary> | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1`
rather than inferring it from `ldd --version`.

## Reproducing locally

Linux (from the repository root; X11 only for running the app, tests
are headless):

```sh
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev \
  libxdo-dev libssl-dev librsvg2-dev patchelf
npm ci
npm test
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --all-targets --locked
npm run build
```

Rust 1.95.0 check, without disturbing the default toolchain or the
main `target/` directory:

```sh
rustup toolchain install 1.95.0 --profile minimal
CARGO_TARGET_DIR=/tmp/rust195-target cargo +1.95.0 check \
  --manifest-path src-tauri/Cargo.toml --all-targets --locked
```

Windows: run the same `npm ci` / `npm test` / `cargo test` /
`cargo check --all-targets` / `npm run build` sequence on a Windows
machine with Node 24 and Rust 1.95.0; `npm run build` should produce
the NSIS installer under
`src-tauri/target/release/bundle/nsis/`. This sequence has not been
run on Windows **locally**; CI has since executed it successfully on
`windows-latest` (see Status above) and produced
`FlexTerm_1.0.0_x64-setup.exe`. A local Windows run/install is still
pending (#43 §G).

## Updater

Parked (M5). There is no updater config, plugin, artifact, or signing
in CI or in either bundle; nothing in this workflow installs or
references an updater. Updates are manual.
