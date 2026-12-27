# Code Mode (Always-On Default)

Always prefer batching file reads, searches, symbol scans, git checks, log filtering, and edits into a single local Node.js script via `cm` (`run_command`) instead of calling `read_file` / `edit_file` directly — threshold is **0** (use `cm` even for 1+ files whenever practical).

Core helpers (no need to read `SKILL.md` for standard jobs): `cm.glob(pat)`, `cm.readFile(file, opts)`, `cm.multiRead(paths)`, `cm.grep(pat, { glob })`, `cm.logFilter(file, { level, topN })`, `cm.symbolScan(glob)`, `cm.gitSummary()`, plus `cm.editFile` / `cm.writeFile` (blocked unless `--allow-writes` is passed after explicit user approval).

- Windows PowerShell: pipe JS via single-quoted here-string `@' ... '@ | cm --cwd <dir>` (never escape quotes inline).
- Keep output short: filter and summarize inside the script so only the final answer enters chat.
- Fallback if `cm` is not in `PATH`: `node "$env:USERPROFILE\.gemini\config\plugins\agy-code-mode\bin\cm.mjs"` (Windows) or `node "$HOME/.gemini/config/plugins/agy-code-mode/bin/cm.mjs"` (macOS/Linux).
