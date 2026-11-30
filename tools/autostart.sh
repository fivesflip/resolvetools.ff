#!/bin/bash
# Edit Tools Autostart: opens the plugin automatically when DaVinci Resolve starts.
#   tools/autostart.sh install | uninstall | status
# Builds ~/Applications/Edit Tools Autostart.app (stay-open AppleScript, no Dock icon) and starts it
# at login. It needs the Accessibility permission to click Resolve's menu; macOS asks on first use.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/Applications/Edit Tools Autostart.app"
LABEL="com.fivesflip.resolvetools.autostart"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

case "${1:-status}" in
  install)
    mkdir -p "$HOME/Applications" "$HOME/Library/LaunchAgents"
    pkill -f "Edit Tools Autostart.app" 2>/dev/null || true
    rm -rf "$APP"
    osacompile -s -o "$APP" "$DIR/autostart.applescript"
    /usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$APP/Contents/Info.plist" 2>/dev/null \
      || /usr/libexec/PlistBuddy -c "Set :LSUIElement true" "$APP/Contents/Info.plist"
    /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.fivesflip.resolvetools.autostart" "$APP/Contents/Info.plist" 2>/dev/null \
      || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.fivesflip.resolvetools.autostart" "$APP/Contents/Info.plist"
    codesign --force --deep -s - "$APP" 2>/dev/null || true
    cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-g</string><string>-a</string><string>$APP</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    for i in 1 2 3 4 5; do launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null && break; sleep 1; done
    echo "Autostart installiert: $APP"
    echo "Beim ersten Resolve-Start fragt macOS nach „Bedienungshilfen“ für „Edit Tools Autostart“ – erlauben."
    ;;
  uninstall)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    pkill -f "Edit Tools Autostart.app" 2>/dev/null || true
    rm -f "$PLIST"; rm -rf "$APP"
    echo "Autostart entfernt. Den Eintrag unter Bedienungshilfen kannst du in den Systemeinstellungen löschen."
    ;;
  status)
    pgrep -fl "Edit Tools Autostart.app" >/dev/null && echo "läuft" || echo "läuft nicht"
    ;;
esac
