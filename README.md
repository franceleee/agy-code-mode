# agy-code-mode

Portable **Code Mode** batch toolkit and [Google Antigravity](https://antigravity.google) plugin — inspired by Claude Code's native Code Mode and Google's Tool Retrieval + Code Mode pattern.

Instead of burning 10–15 sequential tool-call turns and replaying raw file/log dumps across every turn of your context window, `agy-code-mode` lets the agent run **one** zero-dependency Node.js script (`cm`) that reads, searches, scans symbols, and filters logs off-context, returning only the distilled summary.

---

## Real-World Live Benchmarks (All 100% Verified on Disk)

We tested `agy-code-mode` head-to-head against native Antigravity tools across **4 live jobs** — from small edits to large log debugging — to find where Code Mode truly saves tokens and where native parallel tools are already better (`benchmark/live-ab-results.json`):

| Job | Model | Uncached Tokens (Before → After) | Uncached Savings | Total Tokens incl. Cache | Time |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **9-File Small Edit** (12 small files) | Flash | 30,436 → 35,928 | +18.0% *(native wins)* | 81,858 → 130,713 | 27.3s → 38.6s |
| **24-File Cross-Codebase Rename** | Flash | 39,964 → 30,498 | **-23.7% saved** | 99,811 → 107,814 | 34.2s → 35.1s |
| **2,500-Line Log Debug + Patch** | Flash | 143,316 → 33,357 | **-76.7% saved** | 647,940 → 92,337 (**-85.7%**) | 46.6s → 35.7s |
| **24-Module + 2,440-Line Log Audit** | Neon | 147,228 → 35,018 | **-76.2% saved** | 205,795 → 107,135 (**-47.9%**) | 90.7s → 54.9s |
| **Combined (All 4 Live Tests)** | — | **360,944 → 134,801** | **-62.7% saved** | **1,035,404 → 437,999 (-57.7%)** | **198.8s → 164.3s** |

**Automatic Smart Routing (`rules/AGENTS.md`):** Based on these measurements, the plugin automatically uses native parallel tools for small jobs (<15 small files) and switches to `cm` for large logs/files (500+ lines), repo-wide audits, and bulk 15+ file edits. Run `cm stats` anytime to see your estimated tokens saved locally.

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
