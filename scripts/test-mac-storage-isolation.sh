#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
stage=$(mktemp -d /tmp/flow-storage-isolation.XXXXXX)
cleanup(){
 for name in A B; do
  if [ -x "$stage/$name.app/Contents/MacOS/Probe" ]; then "$stage/$name.app/Contents/MacOS/Probe" cleanup || true; fi
 done
 rm -rf "$stage"
}
trap cleanup EXIT
mac_sdk=$(xcrun --sdk macosx --show-sdk-path)
xcrun swiftc -target "$(uname -m)-apple-ios17.0-macabi" -sdk "$mac_sdk" \
 "$root/ios/Shared/WidgetSchedule.swift" "$root/ios/AIPlanner/LocalReplicaStore.swift" \
 "$root/scripts/fixtures/mac-storage-isolation.swift" -o "$stage/Probe"
identity=$(uuidgen | tr '[:upper:]' '[:lower:]')
for name in A B; do
 bundle="$stage/$name.app"
 mkdir -p "$bundle/Contents/MacOS"
 cp "$stage/Probe" "$bundle/Contents/MacOS/Probe"
 /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.arinpace.flow.storage-isolation-test.$identity.$name" "$bundle/Contents/Info.plist" >/dev/null
 /usr/libexec/PlistBuddy -c 'Add :CFBundleExecutable string Probe' "$bundle/Contents/Info.plist"
 "$bundle/Contents/MacOS/Probe" write
done
# Recheck both after each app has written its own account and local copy.
"$stage/A.app/Contents/MacOS/Probe" read
"$stage/B.app/Contents/MacOS/Probe" read
