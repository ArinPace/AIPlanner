#!/bin/bash
# Native AppKit WebKit is required for ChatGPT Cloud Browser's WebRTC stream.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
build=${FLOW_MAC_BUILD_DIR:-/tmp/FlowNativeMacBuild}
"$root/scripts/build-macos-native.sh"
source_app="$build/Flow.app"
destination="$HOME/Applications/Flow.app"
stage=$(mktemp -d "${TMPDIR:-/tmp}/flow-native-install.XXXXXX")
trap 'rm -rf "$stage"' EXIT
codesign --verify --deep --strict "$source_app"
mkdir -p "$HOME/Applications"
if [ -e "$destination" ]; then
  existing=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$destination/Contents/Info.plist")
  if [ "$existing" != com.arinpace.flow.mac ]; then
    echo "A different app exists at $destination; refusing to replace it.";exit 1
  fi
  osascript -e 'tell application "Flow" to quit'
  for attempt in {1..30};do
    if ! pgrep -f '^/Users/[^/]+/Applications/Flow.app/Contents/MacOS/(AIPlanner|Flow)( |$)' >/dev/null;then break;fi
    sleep 0.1
  done
  if pgrep -f '^/Users/[^/]+/Applications/Flow.app/Contents/MacOS/(AIPlanner|Flow)( |$)' >/dev/null;then echo 'Flow is still running; installation stopped.';exit 1;fi
  mv "$destination" "$stage/previous.app"
fi
if ! ditto "$source_app" "$destination" || ! codesign --verify --deep --strict "$destination";then
  rm -rf "$destination"
  if [ -d "$stage/previous.app" ];then mv "$stage/previous.app" "$destination";fi
  exit 1
fi
open "$destination" --args "$@"
echo "Installed and opened native macOS Flow at $destination"
