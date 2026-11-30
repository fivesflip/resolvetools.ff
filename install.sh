#!/bin/bash
# Edit Tools for DaVinci Resolve Studio – installer (macOS)
#   curl -fsSL https://raw.githubusercontent.com/fivesflip/resolvetools.ff/main/install.sh | bash
#   … | bash -s -- --enhance     also sets up Interview Enhance (ffmpeg + Python environment)
#   … | bash -s -- --autostart   also opens the plugin automatically with Resolve (needs Accessibility)
set -euo pipefail

REPO="fivesflip/resolvetools.ff"
BMD="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
PLUGINS="$BMD/Workflow Integration Plugins"
DEST="$PLUGINS/com.fivesflip.resolvetools"
BRIDGE="$BMD/Developer/Workflow Integrations/Examples/SamplePlugin/WorkflowIntegration.node"
SCRIPTS="$HOME/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Edit"
VENV="$HOME/Library/Application Support/EditTools/venv"
ENHANCE=0; AUTOSTART=0
for a in "$@"; do case "$a" in --enhance) ENHANCE=1 ;; --autostart) AUTOSTART=1 ;; esac; done

[ "$(uname)" = "Darwin" ] || { echo "Nur macOS wird unterstützt."; exit 1; }
[ -f "$BRIDGE" ] || { echo "DaVinci Resolve Studio nicht gefunden ($BRIDGE fehlt)."; exit 1; }
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

# The plugin folder is system-wide; ask for the admin password only if it isn't writable.
SUDO=""
mkdir -p "$PLUGINS" 2>/dev/null && [ -w "$PLUGINS" ] || SUDO="sudo"
if [ -n "$SUDO" ]; then echo "• Plugin-Ordner braucht Admin-Rechte (sudo)"; fi

if [ -d "$DEST/.git" ]; then
  echo "• $DEST ist ein Git-Checkout – aktualisiere mit git pull"
  git -C "$DEST" pull --ff-only
else
  echo "• Lade Edit Tools für Resolve …"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/main" -o "$TMP/main.tgz"
  mkdir -p "$TMP/src"
  tar -xzf "$TMP/main.tgz" -C "$TMP/src" --strip-components 1
  $SUDO mkdir -p "$DEST"
  $SUDO ditto "$TMP/src" "$DEST"
  if [ -n "$SUDO" ]; then $SUDO chown -R "$(id -un)" "$DEST"; fi   # so the panel can update itself
fi
cp "$BRIDGE" "$DEST/WorkflowIntegration.node"
echo "• Installiert nach $DEST"

mkdir -p "$SCRIPTS"
cp "$DEST/scripts/"*.py "$SCRIPTS/"
echo "• Shortcut-Script: Workspace › Scripts › Edit Tools Stabilize"

if [ "$ENHANCE" = 1 ]; then
  command -v brew >/dev/null || { echo "Homebrew fehlt: https://brew.sh installieren, dann erneut ausführen."; exit 1; }
  command -v ffmpeg >/dev/null || brew install ffmpeg
  PY="$(command -v python3.11 || true)"
  if [ -z "$PY" ]; then brew install python@3.11; PY="$(brew --prefix python@3.11)/bin/python3.11"; fi
  if [ ! -x "$VENV/bin/python" ]; then
    echo "• Richte Python-Umgebung für Interview Enhance ein (dauert ein paar Minuten) …"
    mkdir -p "$(dirname "$VENV")"
    "$PY" -m venv "$VENV"
    "$VENV/bin/pip" install --quiet --upgrade pip
  fi
  "$VENV/bin/pip" install --quiet -r "$DEST/tools/requirements.txt"
  echo "• Interview Enhance bereit"
fi

if [ "$AUTOSTART" = 1 ]; then "$DEST/tools/autostart.sh" install; fi

echo
echo "Fertig. DaVinci Resolve Studio neu starten → Workspace › Workflow Integrations › Edit Tools."
echo "Shortcut fürs Stabilisieren: Systemeinstellungen › Tastatur › App-Kurzbefehle, Menütitel „Edit Tools Stabilize“ (siehe README)."
