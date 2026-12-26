# Code Mode (Automatic Smart Routing)

Automatically choose the cheaper path based on job size — do not ask the user which tool to use:

- **Use native parallel `read_file` / `edit_file`** for small or medium jobs (fewer than ~15 small files). Native parallel calls are faster and cheaper than scripting for small sets.
- **Automatically batch into ONE `cm` script via `run_command`** for:
  1. Large files or logs (500+ lines, build dumps, huge JSON/CSV)
  2. Repo-wide searches, symbol audits, or pattern scans
  3. Bulk reads or edits across **15+ files**

Core helpers (no need to read `SKILL.md` for simple jobs): `cm.glob(pat)`, `cm.multiRead(paths)`, `cm.grep(pat, { glob })`, `cm.logFilter(file, { level, topN })`, `cm.symbolScan(glob)`, `cm.gitSummary()`, plus `cm.editFile` / `cm.writeFile` (blocked unless `--allow-writes` is passed after explicit user approval).

- Windows PowerShell: pipe JS via single-quoted here-string `@' ... '@ | cm --cwd <dir>` (never escape quotes inline).
- Keep output short: filter and summarize inside the script so only the final answer enters chat.
- Fallback if `cm` is not in `PATH`: `node "$env:USERPROFILE\.gemini\config\plugins\agy-code-mode\bin\cm.mjs"` (Windows) or `node "$HOME/.gemini/config/plugins/agy-code-mode/bin/cm.mjs"` (macOS/Linux).
