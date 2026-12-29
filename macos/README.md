# Flow for Mac

The Mac app uses **native AppKit WKWebView**, not Mac Catalyst. ChatGPT's Cloud Browser needs WebRTC and Media Source, which are unavailable in the Catalyst WebView on the tested system. Native macOS WebKit supports the actual video stream and remote controls inside Flow's existing sidebar. No additional cloud browser service or hosting is used.

Run `./scripts/run-macos.sh` on a Mac with Xcode installed. It builds and ad-hoc signs the native Mac bundle, verifies it, closes the previous Flow process, installs `~/Applications/Flow.app`, and opens it. An installation failure restores the previous app. `scripts/build-macos-native.sh` builds without installing. The iPhone Xcode target is unchanged; `scripts/run-macos-catalyst.sh` retains the old Mac build for comparison only and cannot support the cloud-browser stream.

The application retains `com.arinpace.flow.mac`, its account-specific ChatGPT website-store identifiers, existing local copy location, and `com.arinpace.flow.mac.state` preferences. It does not reset calendar data, chat history, or connections, and does not copy or log authentication secrets. WebKit may require sign-in again when changing platform stores.

The native host loads the existing Flow web UI and backend. It supports the live ChatGPT sidebar, pinned conversation navigation, regular-chat creation, MCP settings, in-sidebar sign-in popups with the original opener/configuration, file selection/downloads, native Google/WHOOP authentication, local calendar/file replicas, and task notifications. Screen Time and iPhone widget extensions remain unavailable on Mac. Native bridge requests are accepted only from the top-level Flow origin and chat actions are scoped to the active Flow account. Provider popups retain their own handlers; media capture uses the system permission prompt.

Provider DOM scripts are shared with iOS at build time by `scripts/build-native-mac-resources.py`, rather than forking the provider selectors. Ordinary messages in the live sidebar use ChatGPT's original composer and Send action directly. The Mac host does not clone transcript HTML, intercept passwords, or implement a separate cloud browser.

## Native streaming check

After building, run:

```sh
/tmp/FlowNativeMacBuild/Flow.app/Contents/MacOS/Flow --self-test
cat /tmp/flow-native-mac-self-test.json
```

This opens a temporary isolated view with the production chat-host configuration. It sends generated canvas video through two real WebRTC peers, checks decoded video frames, exercises wake-button event delivery and sidebar widths, and verifies that a foreign page cannot invoke privileged native actions. It uses a nonpersistent website store and no account credentials. The test exits after writing its report, with a 35-second watchdog. The actual ChatGPT Cloud Browser still needs an end-to-end check in a signed-in user session.

Developer ID signing, notarization, and App Store distribution remain separate release steps.
