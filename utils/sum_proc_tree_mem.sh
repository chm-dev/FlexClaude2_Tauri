#!/usr/bin/env bash
# Sum memory (RSS) usage in MB of ONE process and all its child processes.
#
# Usage:
#   ./sum_proc_tree_mem.sh <pattern>
#   ./sum_proc_tree_mem.sh 'flexclaude-terminal --type=main'
#   ./sum_proc_tree_mem.sh --pid 133534
#   ./sum_proc_tree_mem.sh --pid=133534
#
# The pattern is treated as an extended regular expression (like grep),
# matched against the command line of each process. It must match
# EXACTLY ONE process: that process is taken as the root and all of its
# descendants (children, grandchildren, ...) are included in the sum.
# If zero or more than one process matches, no sum is printed and the
# script exits with status 1.
#
# --pid pinpoints the root by PID directly, bypassing the pattern
# uniqueness check. --pid and <pattern> are mutually exclusive.
#
# RSS (resident set size, reported by `ps`) is used, not VSZ/swap.
# The helper processes spawned by this script are excluded, so the
# measurement itself is never counted.

set -euo pipefail

usage() {
    echo "Usage: $0 <pattern>" >&2
    echo "       $0 --pid <pid>" >&2
    echo "Example: $0 'flexclaude-terminal --type=main'" >&2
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

# ps -eo pid,ppid,rss,args  ->  PID, parent PID, RSS in KiB, command line.
# awk builds the process tree from the ppid links, finds the unique
# matching root (or the --pid root), walks its descendants (BFS), and
# sums their RSS. LC_ALL=C keeps the decimal separator a dot.
ps -eo pid=,ppid=,rss=,args= | LC_ALL=C awk -v pat="$pattern" -v want_pid="$pid" '
    {
        pid = $1
        ppid = $2
        rss_kb = $3

        cmd = $0
        sub(/^[[:space:]]*[^[:space:]]+[[:space:]]+[^[:space:]]+[[:space:]]+[^[:space:]]+[[:space:]]+/, "", cmd)

        # Exclude this script and its helpers (their cmdlines contain the pattern).
        if (cmd ~ /sum_proc_tree_mem\.sh/ || cmd ~ /^awk -v pat=/ || cmd ~ /^ps -eo pid/) next

        P[pid] = ppid
        R[pid] = rss_kb
        C[pid] = cmd

        if (want_pid == "" && cmd ~ pat)
            roots[++nroots] = pid
    }
    END {
        if (want_pid != "") {
            if (!(want_pid in P)) {
                print "No process with PID " want_pid " found." > "/dev/stderr"
                exit 1
            }
            root = want_pid
        } else {
            if (nroots == 0) {
                print "No process matching pattern \x27" pat "\x27 found." > "/dev/stderr"
                exit 1
            }
            if (nroots > 1) {
                print "Pattern \x27" pat "\x27 matched " nroots " processes (expected exactly 1):" > "/dev/stderr"
                for (i = 1; i <= nroots; i++)
                    print "  PID " roots[i] ": " C[roots[i]] > "/dev/stderr"
                exit 1
            }
            root = roots[1]
        }

        # Breadth-first walk from the root, following ppid links.
        queue[1] = root
        qh = 1
        qt = 1
        total_kb = 0
        nproc = 0
        while (qh <= qt) {
            cur = queue[qh++]
            if (visited[cur]) continue
            visited[cur] = 1
            total_kb += R[cur]
            nproc++
            for (p in P)
                if (P[p] == cur)
                    queue[++qt] = p
        }

        if (want_pid != "")
            print "PID: " want_pid
        else
            print "Pattern: " pat
        print "Root PID: " root
        print "Root command: " C[root]
        print "Processes in tree (including root): " nproc
        print "---"
        for (i = 1; i <= nproc; i++) {
            p = queue[i]
            printf "  PID %d (parent %d)  %6.2f MB  %s\n", p, P[p], R[p] / 1024, C[p]
        }
        print "---"
        printf "Total memory (RSS): %.2f MB\n", total_kb / 1024
    }
'
