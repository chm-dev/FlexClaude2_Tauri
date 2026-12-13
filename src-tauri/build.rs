fn main() {
    // Self-heal a corrupted tauri-codegen asset cache.
    //
    // tauri-codegen 2.8.0 caches every embedded frontend asset under
    // `$OUT_DIR/tauri-codegen-assets/<blake3-of-content>.<ext>` and skips the copy when a file
    // with that name already exists. If a build is interrupted between `File::create` and the
    // brotli write, a 0-byte entry is left behind, and every later build reuses it: at runtime
    // the decompression fails (`.ok()?` -> None in tauri-utils assets.rs), the asset request
    // falls back to index.html, and the app serves HTML for a .js URL
    // ("SyntaxError: Unexpected token '<'" on lazy-loaded chunks such as the editor).
    // A 0-byte cache entry is never valid, so delete them here and let codegen recreate them
    // from the current frontend dist in this same build.
    if let Ok(out_dir) = std::env::var("OUT_DIR") {
        let cache = std::path::Path::new(&out_dir).join("tauri-codegen-assets");
        if let Ok(entries) = std::fs::read_dir(cache) {
            for entry in entries.flatten() {
                let path = entry.path();
                let is_empty = std::fs::metadata(&path).map(|m| m.len() == 0).unwrap_or(false);
                if is_empty {
                    println!(
                        "cargo:warning=removed corrupt 0-byte embedded-asset cache entry: {}",
                        path.display()
                    );
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }

    tauri_build::build()
}