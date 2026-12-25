#!/bin/bash
set -euo pipefail
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DESKTOP=$(xdg-user-dir DESKTOP)
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
mkdir -p "$DESKTOP" "$DATA/applications" "$DATA/icons/hicolor/scalable/apps"
install -m 644 "$ROOT/assets/webdesk.svg" "$DATA/icons/hicolor/scalable/apps/webdesk.svg"
# Échapper les chemins selon la syntaxe des valeurs Exec des fichiers desktop.
EXEC_PATH=${ROOT//\\/\\\\}
EXEC_PATH=${EXEC_PATH//\"/\\\"}
EXEC_PATH=${EXEC_PATH//\$/\\\$}
EXEC_PATH=${EXEC_PATH//\`/\\\`}
EXEC_PATH=${EXEC_PATH//%/%%}
FILE="$DATA/applications/webdesk.desktop"
cat > "$FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=WebDesk
GenericName=Applications web locales
Comment=Importer et exécuter des sites statiques avec stockage privé
Exec="$EXEC_PATH/scripts/linux-container.sh" run
Path=$ROOT
Icon=webdesk
Terminal=false
Categories=Development;
StartupNotify=true
EOF
chmod 755 "$FILE"
install -m 755 "$FILE" "$DESKTOP/WebDesk.desktop"
if command -v desktop-file-validate >/dev/null; then desktop-file-validate "$FILE"; fi
if command -v update-desktop-database >/dev/null; then update-desktop-database "$DATA/applications"; fi
# Certains bureaux ne prennent pas en charge cet attribut, KDE utilise le bit exécutable.
if command -v gio >/dev/null; then gio set "$DESKTOP/WebDesk.desktop" metadata::trusted true 2>/dev/null || true; fi
printf 'Raccourci installé : %s\n' "$DESKTOP/WebDesk.desktop"
