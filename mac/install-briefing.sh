#!/bin/bash
# Installs the daily briefing <-> Things sync on this Mac. Open the briefing page and pick its code first.
# Usage: curl -fsSL https://raw.githubusercontent.com/dustdingo/jarvis/main/mac/install-briefing.sh | bash -s -- [notes folder]
set -e
VAULT="$1"
API="https://opgpxgvyacsyjdrdcoev.supabase.co/rest/v1/rpc"
KEY="sb_publishable_K9Bwe2z2rRG5FBGeP9Q8YQ_-0aaoKhG"
DIR="$HOME/Library/Application Support/Jarvis Briefing"
LABEL="com.erickson.briefing-things"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/briefing-things.log"
mkdir -p "$DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
chmod 700 "$DIR"

curl -fsSL https://raw.githubusercontent.com/dustdingo/jarvis/main/mac/things-sync.js -o "$DIR/things-sync.js"
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# This Mac makes its own token. The briefing code is only used to register it, and isn't kept.
TOKEN="$(openssl rand -hex 32)"
SHA="$(printf '%s' "$TOKEN" | openssl dgst -sha256 | awk '{print $NF}')"
printf 'Briefing code (it stays hidden as you type): ' > /dev/tty
IFS= read -rs CODE < /dev/tty; echo > /dev/tty
ANSWER="$(printf '{"p_code":"%s","p_sha":"%s"}' "$(esc "$CODE")" "$SHA" | curl -sS --max-time 30 -X POST "$API/brief_mac_setup" -H "apikey: $KEY" -H 'Content-Type: application/json' --data-binary @-)"
unset CODE
case "$ANSWER" in *'"ok"'*) ;; *) echo "That code didn't work. Nothing was installed. ($ANSWER)"; exit 1;; esac
(umask 077; printf '{"token":"%s","vault":"%s"}' "$(esc "$TOKEN")" "$(esc "$VAULT")" > "$DIR/config.json")

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/osascript</string><string>-l</string><string>JavaScript</string>
    <string>$DIR/things-sync.js</string>
  </array>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL

echo "Test run (click OK if macOS asks about Things)..."
osascript -l JavaScript "$DIR/things-sync.js" < /dev/null

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. It now syncs every 2 minutes. If another Things popup appears, click OK."
echo "Log: $LOG"
