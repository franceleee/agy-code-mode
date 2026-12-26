---
name: code-mode
description: >-
  Batch multi-file reads, regex searches, symbol scans, git summaries, and large
  log filtering into a single local Node.js script via `cm` so raw intermediate
  data never bloats the LLM context window. Use whenever inspecting 3+ files,
  auditing a codebase, or analyzing noisy logs/outputs.
---

# Code Mode (`cm`) — Batch Workspace Execution

`cm` runs an async JavaScript snippet locally with a zero-dependency workspace toolkit (`cm`) pre-injected. Instead of 10–15 back-and-forth `read_file` and shell turns, run **1 script**, filter/aggregate inside JS, and print only the distilled result.

## When to Use vs. Skip (Backed by Live A/B Tests)

- **Use `cm` automatically:** large logs or files (500+ lines), repo-wide audits/greps, symbol scans, or bulk reads/edits across **15+ files** (saves 24–86% tokens).
- **Skip `cm` (use native parallel `read_file` / `edit_file`):** small/medium jobs under ~15 small files (native parallel calls are faster and cheaper than scripting).

## Invocation (Windows PowerShell 5.1)

Always use a **single-quoted here-string** (`@' ... '@`) piped into `cm` so PowerShell never mangles quotes or `$` variables:

```powershell
@'
const files = await cm.glob("src/**/*.{js,ts}");
const hits = await cm.grep(/TODO|FIXME/, { glob: "src/**/*.{js,ts}" });
const git = await cm.gitSummary();
return { fileCount: files.length, todoCount: hits.length, topTodos: hits.slice(0, 10), branch: git.branch };
'@ | cm --cwd "C:\path\to\project"
```

If `cm` is not on `PATH` in a fresh shell session, invoke the installed script directly:
```powershell
node "$env:USERPROFILE\.gemini\config\plugins\agy-code-mode\bin\cm.mjs" --cwd "C:\path\to\project"
```

### Quick Subcommands (Zero Script Needed)

- `cm tree [dir] [depth]` — compact ASCII tree
- `cm grep <pattern> [glob]` — parallel search across files
- `cm symbols [glob]` — exported functions/classes/structs/routes
- `cm git` — branch, short status, diff `--stat`, recent commits
- `cm tools [query]` — list toolkit helpers
- `cm describe <tool1,tool2>` — show exact method signatures
- `cm stats` — estimated tokens saved (today / last 7 days / all time)

## Injected Toolkit API (`cm`)

Inside any script, `cm` (toolkit), `path` (`node:path`), and `console` are pre-injected at top-level `async`:

| Helper | Purpose |
| :--- | :--- |
| `await cm.glob(pattern, { maxFiles, ignore })` | Find files (auto-ignores `.git`, `node_modules`, `target`, `dist`, `__pycache__`) |
| `await cm.fileTree(dir, { maxDepth, maxEntries })` | Compact directory tree |
| `await cm.readFile(file, { startLine, endLine, maxChars })` | Read file or 1-indexed line slice |
| `await cm.multiRead(paths, { startLine, endLine, maxCharsPerFile })` | Parallel `Promise.all` read |
| `await cm.grep(pattern, { glob, ignoreCase, maxMatches, contextLines })` | Parallel search returning `{ file, line, text, context? }[]` |
| `await cm.symbolScan(globPattern)` | Extract JS/TS/Py/Rust/Go exports, functions, classes, structs |
| `await cm.logFilter(file, { level, pattern, dedupe, topN, tail })` | Deduplicate timestamps/IDs in huge logs and rank top recurring errors |
| `await cm.stat(file)` | Size, line count, modified timestamp |
| `await cm.gitSummary({ recentCommits })` | Branch, status, diff `--stat`, recent commits |
| `await cm.editFile(file, target, replacement, { all })` | Exact replace (**blocked unless `--allow-writes`**) |
| `await cm.writeFile(file, content, { append })` | Write file (**blocked unless `--allow-writes`**) |

## Guardrails & Flags

- **Read-only by default:** `editFile` and `writeFile` throw `WRITE_BLOCKED` unless `--allow-writes` is explicitly passed (only after user approval / `go`).
- **Output cap:** Default `--max-out 8000` chars so runaway scripts never flood context. Refine your filter inside JS before increasing `--max-out`.
- **Timeout:** Default `--timeout 30000` ms.
- **Run log:** Compact metadata (no file contents) appends to `~/.gemini/cache/agy-code-mode-runs.jsonl` for tracking token savings. Pass `--no-log` to skip.
