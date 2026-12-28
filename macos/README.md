# Flow for Mac

Flow uses Mac Catalyst to share the iPhone app's persistent WebKit session, file handling, authentication and ChatGPT website relay. The Mac build uses the laptop web layout and a desktop user agent; it does not enable the iPhone bottom dock or phone-specific safe-area layout. The Mac idiom uses 1:1 display scaling, matching website CSS pixels to Mac points instead of shrinking the interface to iPad compatibility scale. Minimum window size is 740 × 500 Mac points.

Run `./scripts/run-macos.sh` on a Mac with Xcode installed. It builds for the current Mac, ad-hoc signs the development bundle, installs `~/Applications/Flow.app`, and opens it. Existing Planner cloud accounts and data are unchanged. Flow and ChatGPT require sign-in on the Mac; sessions are stored separately from the iPhone.

The app continues to use the existing cloud backend. This is not the proposed local-storage/snapshot-sync migration. iPhone Screen Time enforcement and iPhone widget extensions are unavailable in this Mac build; the calendar, notes, To-do and website relay are retained. App Store distribution, Developer ID signing and notarization are separate release steps.

The iPhone target still builds its widgets and focus-monitor extensions. Catalyst excludes those iOS extension binaries and uses explicit unavailable controls for the iPhone Screen Time APIs.

The ChatGPT session browser has Back and Return to ChatGPT (home) controls so choosing the wrong sign-in provider does not trap the session. Both preserve the existing website store; navigation is blocked during an active reply. The macOS app menu is named Flow.

The Mac main window hides its separate title bar and uses a small AppKit bundle to position the actual system window controls beside the web toolbar. The control group passes mouse events through empty space; no native toolbar overlays the web buttons. Controls return to their system parent during full-screen transitions, then move back on exit. A reserved left inset keeps the web controls clear of Close/Minimize/Zoom. Other platforms retain their existing layouts.

Sign-in navigation stays inside its browser view instead of being promoted to the Mac window toolbar. Background relay attachment keeps those navigation controls hidden, while explicitly opened ChatGPT and website sign-in views show them normally.
