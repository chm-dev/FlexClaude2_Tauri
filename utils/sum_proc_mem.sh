#!/usr/bin/env bash
# Sum memory (RSS) usage in MB of all processes matching a pattern.
#
# Usage:
#   ./sum_proc_mem.sh <pattern>
#   ./sum_proc_mem.sh flexcl
#   ./sum_proc_mem.sh 'myapp|otherapp'
#   ./sum_proc_mem.sh --pid 133534
#   ./sum_proc_mem.sh --pid=133534
#
# The pattern is treated as an extended regular expression (like grep),
# matched against the command line of each process. --pid sums only the
# single process with that PID (mutually exclusive with <pattern>).
# RSS (resident set size, reported by `ps`) is used, not VSZ/swap.
# The helper processes spawned by this script are excluded, so the
# search itself is never counted (unlike `ps aux | grep <pattern>`).

set -euo pipefail

usage() {
    echo "Usage: $0 <pattern>" >&2
    echo "       $0 --pid <pid>" >&2
    echo "Example: $0 flexcl" >&2
    echo "         $0 --pid 133534" >&2
}

pattern=""
pid=""
while [[ $# -gt 0 ]]; do
    case $1 in
        --pid)
            [[ $# -ge 2 && -n "${2:-}" ]] || { usage; exit 1; }
            pid=$2; shift 2 ;;
        --pid=*)
            pid=${1#--pid=}; shift ;;
        -h|--help)
            usage; exit 0 ;;
        --)
            shift
            [[ $# -eq 1 && -n "${1:-}" ]] || { usage; exit 1; }
            pattern=$1; shift ;;
        -*)
            echo "Unknown option: $1" >&2; usage; exit 1 ;;
        *)
            [[ -z $pattern ]] || { echo "Only one pattern allowed." >&2; usage; exit 1; }
            pattern=$1; shift ;;
    esac
done

if [[ -z $pid && -z $pattern ]]; then
    usage; exit 1
fi
if [[ -n $pid && -n $pattern ]]; then
    echo "--pid and <pattern> are mutually exclusive." >&2; usage; exit 1
fi
if [[ -n $pid && ! $pid =~ ^[0-9]+$ ]]; then
    echo "Invalid PID: $pid" >&2; exit 1
fi

# ps -eo pid,rss,args  ->  PID, RSS in KiB, then the full command line.
# awk strips the leading PID/RSS fields, then either matches the
# pattern against the command line only, or selects the --pid process.
# LC_ALL=C keeps the decimal separator a dot regardless of locale.
read -r total_mb count <<<"$(
    ps -eo pid=,rss=,args= | LC_ALL=C awk -v pat="$pattern" -v want_pid="$pid" '
        {
            proc_pid = $1
            rss_kb_field = $2
            cmd = $0
            sub(/^[[:space:]]*[^[:space:]]+[[:space:]]+[^[:space:]]+[[:space:]]+/, "", cmd)

            # Exclude this script and its helpers (they contain the pattern).
            if (cmd ~ /sum_proc_mem\.sh/ || cmd ~ /^awk -v pat=/ || cmd ~ /^ps -eo pid/) next

            if (want_pid != "") {
                if (proc_pid + 0 == want_pid + 0) {
                    rss_kb += rss_kb_field
                    count++
                }
            } else if (cmd ~ pat) {
                rss_kb += rss_kb_field
                count++
            }
        }
        END {
            printf "%.2f %d", rss_kb / 1024, count + 0
        }
    '
)"

if [[ -n $pid ]]; then
    printf 'PID: %s\n' "$pid"
else
    printf 'Pattern: %s\n' "$pattern"
fi
printf 'Processes: %s\n' "$count"
printf 'Total memory (RSS): %s MB\n' "$total_mb"
