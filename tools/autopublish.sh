#!/bin/bash
# Runs tools/autopublish.js as a LaunchAgent, so it starts with the Mac (developer machine only).
#   tools/autopublish.sh install | uninstall | status
set -euo pipefail
LABEL="com.fivesflip.resolvetools.autopublish"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node || true)"
LOGDIR="$HOME/Library/Logs/EditTools"

case "${1:-status}" in
  install)
    [ -n "$NODE" ] || { echo "node fehlt"; exit 1; }
    mkdir -p "$HOME/Library/LaunchAgents" "$LOGDIR"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/autopublish.js</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>$LOGDIR/resolvetools-autopublish.err.log</string>
</dict></plist>
EOF
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    # bootout finishes asynchronously: retry until launchd accepts the new job
    for i in 1 2 3 4 5 6 7 8 9 10; do
      launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null && break
      [ "$i" = 10 ] && { echo "launchctl bootstrap fehlgeschlagen"; exit 1; }
      sleep 1
    done
    echo "Auto-Publish läuft. Log: $LOGDIR/resolvetools-autopublish.log"
    ;;
  uninstall)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "Auto-Publish entfernt."
    ;;
  status)
    launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -E "state|pid" || echo "nicht installiert"
    ;;
esac
