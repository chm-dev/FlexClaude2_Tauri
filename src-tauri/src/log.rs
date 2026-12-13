//! Minimal append-only startup/diagnostic log (plan R4: "log to a file").
//!
//! The app ships as `#![windows_subsystem = "windows"]` (`main.rs`), so
//! `eprintln!` goes nowhere unless a console happens to be attached. Anything
//! an operator needs to see after the fact — startup mode, global-shortcut
//! registration failures, config write errors — is appended here:
//! `<app config dir>/app.log`, one `<UTC timestamp> <message>` line per call.
//!
//! Best-effort by design: a log that cannot be written must never take the
//! app down, so failures degrade to `eprintln!`.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// Appends one timestamped line. Never panics, never blocks startup for long.
pub fn line(dir: &Path, message: &str) {
    let stamp = utc_stamp(SystemTime::now());
    let text = format!("{stamp} {message}\n");

    match OpenOptions::new().create(true).append(true).open(dir.join("app.log")) {
        Ok(mut file) => {
            let _ = file.write_all(text.as_bytes());
        }
        Err(e) => eprintln!("app.log unwritable ({}): {e}", dir.join("app.log").display()),
    }
}

/// `YYYY-MM-DDTHH:MM:SSZ` from a `SystemTime`. Hand-rolled (civil-from-days,
/// Howard Hinnant's algorithm) to keep the dependency surface at zero — the
/// `windows`/`chrono` crates are not worth it for one log line.
fn utc_stamp(now: SystemTime) -> String {
    let secs = now
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let (h, m, s) = (tod / 3600, (tod % 3600) / 60, tod % 60);

    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}Z")
}

/// Days since 1970-01-01 → (year, month, day). Valid for all non-negative
/// `days`; epoch-negative values are not reachable here (clocks pre-1970).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097; // day of era [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365; // year of era
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // day of year [0, 365]
    let mp = (5 * doy + 2) / 153; // March-based month index
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn epoch_is_1970_jan_1() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
    }

    #[test]
    fn known_dates() {
        // Anchors checked against `Get-Date -UFormat %s` on this machine.
        // 2026-12-13T00:00:00Z = epoch 1797120000 = day 20800.
        assert_eq!(civil_from_days(1_797_120_000 / 86_400), (2026, 12, 13));
        // 2024-02-29 (leap year) = day 19782.
        assert_eq!(civil_from_days(19_782), (2024, 2, 29));
        // 2000-01-01, the 2000-century leap case.
        assert_eq!(civil_from_days(10_957), (2000, 1, 1));
    }

    #[test]
    fn utc_stamp_format_and_clock() {
        let now = SystemTime::now();
        let stamp = utc_stamp(now);
        assert_eq!(stamp.len(), 20, "expected YYYY-MM-DDTHH:MM:SSZ");
        assert!(stamp.ends_with('Z'));
        assert_eq!(&stamp[4..5], "-");
        assert_eq!(&stamp[10..11], "T");
        // The hour part must parse.
        let h: u32 = stamp[11..13].parse().unwrap();
        assert!(h < 24);
    }
}