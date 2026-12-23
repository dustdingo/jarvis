#!/bin/bash
# Installs the Jarvis <-> Reminders sync on this Mac.
# Usage: curl -fsSL https://raw.githubusercontent.com/dustdingo/jarvis/main/mac/install.sh | bash -s <token>
set -e
TOKEN="$1"
[ -n "$TOKEN" ] || { echo "Usage: install.sh <token>"; exit 1; }
DIR="$HOME/Library/Application Support/Jarvis"
PLIST="$HOME/Library/LaunchAgents/com.erickson.jarvis-reminders.plist"
LOG="$HOME/Library/Logs/jarvis-reminders.log"
mkdir -p "$DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"

curl -fsSL https://raw.githubusercontent.com/dustdingo/jarvis/main/mac/reminders-sync.js -o "$DIR/reminders-sync.js"
printf '%s' "$TOKEN" > "$DIR/token"; chmod 600 "$DIR/token"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.erickson.jarvis-reminders</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/osascript</string><string>-l</string><string>JavaScript</string>
    <string>$DIR/reminders-sync.js</string>
  </array>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL

echo "Test run (click OK if macOS asks about Reminders)..."
osascript -l JavaScript "$DIR/reminders-sync.js"

launchctl bootout "gui/$(id -u)/com.erickson.jarvis-reminders" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. It now syncs every 2 minutes. If another Reminders popup appears, click OK."
echo "Log: $LOG"
