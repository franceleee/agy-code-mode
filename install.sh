#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_DIR="$HOME/.gemini/config/plugins/agy-code-mode"
SHIM_DIR="$HOME/.local/bin"
SHIM_PATH="$SHIM_DIR/cm"

echo "Installing agy-code-mode plugin to $PLUGIN_DIR ..."
rm -rf "$PLUGIN_DIR"
mkdir -p "$PLUGIN_DIR" "$SHIM_DIR"

cp "$REPO_ROOT/plugin.json" "$REPO_ROOT/README.md" "$REPO_ROOT/LICENSE" "$PLUGIN_DIR/"
cp -R "$REPO_ROOT/assets" "$REPO_ROOT/core" "$REPO_ROOT/bin" "$REPO_ROOT/skills" "$REPO_ROOT/rules" "$PLUGIN_DIR/"
chmod +x "$PLUGIN_DIR/bin/cm.mjs"

cat > "$SHIM_PATH" <<'EOF'
#!/usr/bin/env bash
exec node "$HOME/.gemini/config/plugins/agy-code-mode/bin/cm.mjs" "$@"
EOF
chmod +x "$SHIM_PATH"

node "$PLUGIN_DIR/bin/cm.mjs" tools >/dev/null
echo "Installed agy-code-mode successfully!"
echo "  Plugin: $PLUGIN_DIR"
echo "  CLI:    $SHIM_PATH (ensure ~/.local/bin is in your PATH)"
