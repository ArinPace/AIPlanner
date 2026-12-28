#!/bin/bash
set -euo pipefail
[ "${EFFECTIVE_PLATFORM_NAME:-}" = "-maccatalyst" ] || exit 0
root="$(cd "$SRCROOT/.." && pwd)"
source_dir="$root/macos/WindowChrome"
bundle="$TARGET_BUILD_DIR/$PLUGINS_FOLDER_PATH/FlowWindowChrome.bundle"
mkdir -p "$bundle/Contents/MacOS" "$DERIVED_FILE_DIR/FlowWindowChrome"
cp "$source_dir/Info.plist" "$bundle/Contents/Info.plist"
mac_sdk=$(xcrun --sdk macosx --show-sdk-path)
objects=()
for architecture in $ARCHS; do
  object="$DERIVED_FILE_DIR/FlowWindowChrome/$architecture"
  xcrun --sdk macosx clang -fobjc-arc -fmodules -framework AppKit -bundle \
    -isysroot "$mac_sdk" -target "$architecture-apple-macos11" \
    "$source_dir/WindowChrome.m" -o "$object"
  objects+=("$object")
done
xcrun lipo -create "${objects[@]}" -output "$bundle/Contents/MacOS/FlowWindowChrome"
if [ "${CODE_SIGNING_ALLOWED:-NO}" = YES ]; then
  codesign --force --sign "${EXPANDED_CODE_SIGN_IDENTITY:--}" "$bundle"
fi
