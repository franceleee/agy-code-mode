# agy-code-mode

Portable **Code Mode** batch toolkit and [Google Antigravity](https://antigravity.google) plugin — inspired by Claude Code's native Code Mode and Google's Tool Retrieval + Code Mode pattern.

Instead of burning 10–15 sequential tool-call turns and replaying raw file/log dumps across every turn of your context window, `agy-code-mode` lets the agent run **one** zero-dependency Node.js script (`cm`) that reads, searches, scans symbols, and filters logs off-context, returning only the distilled summary.

---

## Real-World Live Benchmark (Gemini 4 Neon)

Two fresh Antigravity agents solved the **exact same read-only audit** on a 24-module backend + 2,440-line service log (finding unguarded routes, deprecated config keys, exact error counts, and top recurring error module). Both achieved **100% exact accuracy** (`benchmark/live-ab-results.json`):

| Metric | Baseline (Native Tools Only) | With `agy-code-mode` | Real-World Savings |
| :--- | :---: | :---: | :---: |
| **Fresh Input Tokens** | 133,387 | 30,857 | **-76.9%** |
| **Output + Thinking Tokens** | 13,841 | 4,161 | **-69.9%** |
| **Uncached Tokens (Input + Output)** | 147,228 | 35,018 | **-76.2%** |
| **Total Tokens (incl. cache reads)** | 205,795 | 107,135 | **-47.9%** |
| **Wall-Clock Time** | 90.7 s | 54.9 s | **1.65× faster** |
| **Exact Answer Match** | Yes | Yes | Identical |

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
