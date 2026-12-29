#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
build=${FLOW_MAC_BUILD_DIR:-/tmp/FlowNativeMacBuild}
mkdir -p "$build/Flow.app/Contents/MacOS" "$build/Flow.app/Contents/Resources"
python3 "$root/scripts/build-native-mac-resources.py" "$build/Flow.app/Contents/Resources/ProviderScripts.json"
python3 - "$root" "$build" <<'PY'
from pathlib import Path
import plistlib,sys
root=Path(sys.argv[1]);out=Path(sys.argv[2]);info=plistlib.loads((root/'ios/AIPlanner/Info.plist').read_bytes())
for k in ['LSRequiresIPhoneOS','UIApplicationSceneManifest','UILaunchScreen','UISupportedInterfaceOrientations','UIBackgroundModes']:info.pop(k,None)
info.update(CFBundleIdentifier='com.arinpace.flow.mac',CFBundleExecutable='Flow',CFBundleName='Flow',CFBundleDisplayName='Flow',CFBundleVersion='2',CFBundleShortVersionString='1.0',LSMinimumSystemVersion='14.0',NSHighResolutionCapable=True,NSPrincipalClass='NSApplication',CFBundleIconFile='Flow.icns')
plistlib.dump(info,(out/'Flow.app/Contents/Info.plist').open('wb'))
# Reuse pure Swift schedule validation and notification planning; no iOS UI types.
s=(root/'ios/Shared/TaskNotifications.swift').read_text().split('#if os(iOS)')[0]
(out/'NotificationPlan.swift').write_text(s)
s=(root/'ios/Shared/WidgetSchedule.swift').read_text().split('enum WidgetTimeOverrides')[0]
(out/'ScheduleTypes.swift').write_text(s)
s=(root/'ios/AIPlanner/LocalReplicaStore.swift').read_text().replace('#if targetEnvironment(macCatalyst)','#if os(macOS) || targetEnvironment(macCatalyst)')
(out/'LocalReplicaStore.swift').write_text(s)
PY
iconset="$build/Flow.iconset"
mkdir -p "$iconset"
for side in 16 32 128 256 512;do
 sips -z "$side" "$side" "$root/ios/AIPlanner/Assets.xcassets/AppIcon.appiconset/AppIcon.png" --out "$iconset/icon_${side}x${side}.png" >/dev/null
 doubled=$((side*2))
 sips -z "$doubled" "$doubled" "$root/ios/AIPlanner/Assets.xcassets/AppIcon.appiconset/AppIcon.png" --out "$iconset/icon_${side}x${side}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$build/Flow.app/Contents/Resources/Flow.icns"
xcrun clang -fobjc-arc -mmacosx-version-min=14.0 -c "$root/macos/WindowChrome/WindowChrome.m" -o "$build/WindowChrome.o"
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" -O -framework AppKit -framework WebKit -framework UserNotifications -framework AuthenticationServices \
 "$root/macos/FlowNative/FlowMac.swift" "$root/macos/FlowNative/SelfTest.swift" "$root/ios/AIPlanner/AppConfiguration.swift" "$root/ios/AIPlanner/NativeAuthentication.swift" "$build/LocalReplicaStore.swift" "$build/NotificationPlan.swift" "$build/ScheduleTypes.swift" "$build/WindowChrome.o" -o "$build/Flow.app/Contents/MacOS/Flow"
codesign --force --deep --sign - "$build/Flow.app"
codesign --verify --deep --strict "$build/Flow.app"
echo "Built $build/Flow.app"
