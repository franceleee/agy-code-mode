# Code Mode (Batch-First Rule)

When a task needs reading or searching 3+ files, scanning symbols, auditing patterns, or filtering large logs, batch the work into **one** `cm` script via `run_command` instead of sequential `read_file`/shell calls. Load the `code-mode` skill for the full API.

- Keep `cm` read-only by default; pass `--allow-writes` only after explicit user approval.
- On Windows PowerShell, pipe JS via a single-quoted here-string: `@' ... '@ | cm --cwd <dir>` (never escape quotes inline).
- Keep output concise: filter and aggregate inside the script, returning only what is needed.
- If `cm` is not in `PATH`, invoke `node "$env:USERPROFILE\.gemini\config\plugins\agy-code-mode\bin\cm.mjs"` (Windows) or `node "$HOME/.gemini/config/plugins/agy-code-mode/bin/cm.mjs"` (macOS/Linux).
