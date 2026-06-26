#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="$ROOT_DIR/src"

UUID="$(sed -n 's/.*"uuid"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$SRC_DIR/metadata.json" | head -n1)"
if [[ -z "$UUID" ]]; then
  echo "Erreur: impossible de lire le uuid depuis src/metadata.json"
  exit 1
fi

TARGET_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

mkdir -p "$TARGET_DIR"
rsync -a --delete \
  --filter='P schemas/gschemas.compiled' \
  --info=name \
  "$SRC_DIR/" "$TARGET_DIR/"

if [[ -d "$TARGET_DIR/schemas" ]]; then
  glib-compile-schemas "$TARGET_DIR/schemas"
fi

if command -v gnome-extensions >/dev/null 2>&1; then
  gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
  gnome-extensions enable "$UUID" >/dev/null 2>&1 || true
fi

current_enabled="$(gsettings get org.gnome.shell enabled-extensions)"
if [[ "$current_enabled" == "[]" ]]; then
  gsettings set org.gnome.shell enabled-extensions "['${UUID}']"
elif [[ "$current_enabled" != *"${UUID}"* ]]; then
  updated_enabled="$(printf "%s" "$current_enabled" | sed "s/]$/, '${UUID}']/")"
  gsettings set org.gnome.shell enabled-extensions "$updated_enabled"
fi

echo "Extension synchronisee: $UUID"
echo "Dossier: $TARGET_DIR"
echo "Si rien ne change en Wayland, deconnecte/reconnecte ta session GNOME."
