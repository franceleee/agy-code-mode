# agy-code-mode

Portable **Code Mode** batch toolkit and [Google Antigravity](https://antigravity.google) plugin — inspired by Claude Code's native Code Mode and Google's Tool Retrieval + Code Mode pattern.

Instead of burning 10–15 sequential tool-call turns and replaying raw file/log dumps across every turn of your context window, `agy-code-mode` lets the agent run **one** zero-dependency Node.js script (`cm`) that reads, searches, scans symbols, and filters logs off-context, returning only the distilled summary.

---

## Real-World Live Benchmarks (16 Suites — 32 Verified Live Runs, Wins & Losses Included)

We tested `agy-code-mode` head-to-head against native Antigravity tools across **16 real-world coding & debugging jobs** (`benchmark/live-ab-results.json`), including jobs where Code Mode was **worse** so the trade-offs are 100% transparent:

### Where Code Mode Wins Big (9 of 16 jobs — 41% to 86% total token savings)
| Job | Model | Uncached Tokens (Before → After) | Uncached Savings | Total Tokens incl. Cache |
| :--- | :---: | :---: | :---: | :---: |
| **2,500-Line Log Debug + Patch** (T3) | Flash | 143,316 → 33,357 | **-76.7%** | 647,940 → 92,337 (**-85.7%**) |
| **5,000-Line 5-Service Log Trace** (T8) | Flash | 222,240 → 52,475 | **-76.4%** | 264,316 → 52,475 (**-80.1%**) |
| **Messy 110-File Feature-Flag Audit** (T15) | Flash | 60,920 → 24,001 | **-60.6%** | 208,016 → 56,158 (**-73.0%**) |
| **60-File Monorepo Security & TODO Scan** (T7) | Flash | 62,796 → 29,503 | **-53.0%** | 142,552 → 44,465 (**-68.8%**) |
| **1,800-Line Build Log + 20-File Fix** (T6) | Flash | 92,901 → 40,129 | **-56.8%** | 345,222 → 120,441 (**-65.1%**) |
| **3-Turn Persistent Chat** (T10) | Flash | 219,640 → 105,911 | **-51.8%** | 572,680 → 283,507 (**-50.5%**) |
| **24-Module + 2,440-Line Log Audit** | Neon | 147,228 → 35,018 | **-76.2%** | 205,795 → 107,135 (**-47.9%**) |
| **30-File Conditional Header Fix** (T9) | Flash | 38,334 → 24,109 | **-37.1%** | 128,302 → 69,074 (**-46.2%**) |
| **35-Commit Git Regression Hunt** (T14) | Flash | 27,477 → 22,011 | **-19.9%** | 83,891 → 49,225 (**-41.3%**) |

### Mixed / Break-Even (4 of 16 jobs)
| Job | Uncached Savings | Total Tokens incl. Cache | Why |
| :--- | :---: | :---: | :--- |
| **24-File Rename** (T2) | **-23.7%** | +8.0% | Native parallel edits kept total close |
| **40-File Multi-Lang Dead Code** (T4) | **-9.6%** | +29.1% | Extra turn reading `SKILL.md` before rule tuning |
| **25-Caller Signature Refactor** (T13) | **-7.4%** | +12.0% | Native parallel `edit_file` handled 25 small edits well |
| **Noisy Test Debug Loop** (T11) | +14.9% | **-2.0%** | Antigravity already truncates huge stdout automatically |

### Where Code Mode Was a Detriment — Native Tools Win (3 of 16 jobs)
| Job | Uncached Cost | Total Tokens incl. Cache | Why Native Tools Won |
| :--- | :---: | :---: | :--- |
| **9-File Small Edit** (T1) | +18.0% worse | +59.7% worse | Parallel `read_file`/`edit_file` is faster & cheaper on <15 small files |
| **6-Layer Bug Trace** (T12) | +19.1% worse | +25.9% worse | Following imports only touched 5 small files (skipped 35 decoys) |
| **Single 10k-Row JSONL File** (T5) | +31.7% worse | +96.6% worse | A 1-line native shell command avoided loading `SKILL.md` |

**Grand Total Across All 16 Live Jobs (including all losses):**
- **Fresh (uncached) tokens:** `1,241,008 → 600,492` (**-51.6% saved**)
- **Total tokens (including cache):** `3,274,128 → 1,724,227` (**-47.3% saved**)

**Always-On Default (`rules/AGENTS.md`):** Threshold is **0** — the plugin defaults to `cm` for file reads, searches, symbol scans, git checks, and log filtering whenever practical (writes remain locked behind `--allow-writes` until explicit user approval).

---

## Live HTML Savings Monitor (`cm web`)

Track your real token and time savings locally in a live dark-mode HTML dashboard (`http://127.0.0.1:4789`, auto-refreshes every 5 seconds, zero dependencies):

![Code Mode Savings Monitor](./assets/dashboard-preview.png)

- **Context-first KPIs:** Shows **Tokens Kept Out of Chat** out of **Total Raw Tokens** (% compressed) right next to your **Total Antigravity Tokens Used** (from local Antigravity transcripts) so savings always have real context.
- **Rich breakdowns:** Plain-English summary, switchable **24-hour / 14-day** charts, per-PC cards, read vs. write split, speed percentiles (median / avg / p95), reliability, top projects, top 5 single-run wins, and a searchable 50-run history table.
- **Multi-PC sync (optional):** Set `AGY_CM_LOG_DIR` or `{ "logDir": "..." }` in `~/.gemini/cache/agy-code-mode-config.json` to a synced folder (Drive/OneDrive/Dropbox). Each PC writes its own `agy-code-mode-runs-<HOST>.jsonl` file (zero sync conflicts) and `cm web` aggregates all PCs automatically.
- **Opt-in Desktop shortcut (Windows):** `install.ps1` asks for your consent (`y/N`, or pass `-WithShortcut`) to create a 1-click **`Code Mode Stats`** Desktop shortcut that launches `cm web` silently in your browser.

### Automated Synthetic Suite (`node benchmark/run-benchmark.mjs`)
Across 3 multi-file tasks on a 36-module codebase + 3,500-line log (`benchmark/results.json`):
- **Turns:** `35 → 3`
- **Fresh tool-output tokens:** `116,416 → 514` (**-99.6%**)
- **Cumulative replayed context tokens:** `849,655 → 37,264` (**-95.6%**)

---

## Features
- **Zero npm dependencies** — Node.js 20+ built-ins only; instant startup on Windows, macOS, and Linux.
- **Zero extra MCP schema tax** — runs through `run_command` + an on-demand Skill (`skills/code-mode/SKILL.md`) + a ~90-token micro-rule (`rules/AGENTS.md`).
- **PowerShell-safe stdin runner** — pipe single-quoted here-strings (`@' ... '@ | cm`) with zero shell escaping bugs.
- **Read-only by default** — `editFile` and `writeFile` throw `WRITE_BLOCKED` unless `--allow-writes` is explicitly passed.
- **Built-in guardrails** — workspace path confinement, `--max-out 8000` char output cap, `--timeout 30000` ms, and lightweight run metadata in `~/.gemini/cache/agy-code-mode-runs.jsonl`.
- **Phase 2 ready** — `core/toolkit.mjs` already exposes `TOOL_CATALOG`, `searchTools()`, and `describeTools()` so an optional MCP server / upstream MCP proxy can wrap it cleanly later.

---

## Install

### Option A: Antigravity CLI (Recommended)
```bash
agy plugin install https://github.com/franceleee/agy-code-mode
```

### Option B: Windows (PowerShell — installs plugin + `cm` CLI shim)
```powershell
gh repo clone franceleee/agy-code-mode "$env:USERPROFILE\.gemini\antigravity\scratch\agy-code-mode"; powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\antigravity\scratch\agy-code-mode\install.ps1"
```

### Option C: macOS / Linux (installs plugin + `cm` CLI shim)
```bash
gh repo clone franceleee/agy-code-mode "$HOME/.gemini/antigravity/scratch/agy-code-mode" && bash "$HOME/.gemini/antigravity/scratch/agy-code-mode/install.sh"
```

---

## Quick Usage

```powershell
# Built-in subcommands
cm tree . 3
cm grep "TODO" "src/**/*.js"
cm symbols "src/**/*.{js,ts,py,rs,go}"
cm git
cm tools

# Batched multi-file audit in 1 turn (PowerShell)
@'
const [tree, hits, git] = await Promise.all([
  cm.fileTree(".", { maxDepth: 2 }),
  cm.grep(/TODO|FIXME/, { glob: "**/*.{js,ts,rs,py}" }),
  cm.gitSummary(),
]);
return { branch: git.branch, todos: hits.length, sample: hits.slice(0, 8), tree };
'@ | cm --cwd .
```

## Test & Benchmark

```bash
node --test test/toolkit.test.mjs
node benchmark/run-benchmark.mjs
```

## License

MIT — see [LICENSE](./LICENSE).
