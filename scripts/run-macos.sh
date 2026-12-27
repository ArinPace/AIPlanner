#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
build="$root/ios/build/mac"
destination="$HOME/Applications/Flow.app"
stage=$(mktemp -d "${TMPDIR:-/tmp}/flow-mac.XXXXXX")
trap 'rm -rf "$stage"' EXIT
xcodebuild -project "$root/ios/AIPlanner.xcodeproj" -scheme AIPlanner \
  -configuration Release -destination "platform=macOS,variant=Mac Catalyst,arch=$(uname -m)" \
  -derivedDataPath "$build" CODE_SIGNING_ALLOWED=NO ONLY_ACTIVE_ARCH=YES build > "$stage/build.log" 2>&1 || {
  tail -80 "$stage/build.log"; exit 1;
}
ditto "$build/Build/Products/Release-maccatalyst/AIPlanner.app" "$stage/Flow.app"
codesign --force --deep --sign - "$stage/Flow.app"
codesign --verify --deep --strict "$stage/Flow.app"
mkdir -p "$HOME/Applications"
if [ -e "$destination" ]; then
  existing=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$destination/Contents/Info.plist")
  if [ "$existing" != com.arinpace.flow.mac ]; then
    echo "A different app already exists at $destination; refusing to replace it."; exit 1
  fi
  mv "$destination" "$stage/previous.app"
fi
if ! ditto "$stage/Flow.app" "$destination"; then
  rm -rf "$destination"
  if [ -d "$stage/previous.app" ]; then mv "$stage/previous.app" "$destination"; fi
  exit 1
fi
open "$destination"
echo "Installed and opened $destination"
