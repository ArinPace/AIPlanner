import SwiftUI
import WebKit
import WidgetKit
import CryptoKit

// Use WebKit's iOS 14 Objective-C entry point. The new Swift overlay is absent
// from older simulator runtimes even when building with an older deployment target.
private extension WKWebView {
    @MainActor func plannerCallAsyncJavaScript(_ body:String,arguments:[String:Any],in frame:WKFrameInfo?,contentWorld:WKContentWorld) async throws -> Any? {
        try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Any?,Error>) in
            __callAsyncJavaScript(body,arguments:arguments,inFrame:frame,in:contentWorld,completionHandler:{value,error in
                if let error {continuation.resume(throwing:error)}else{continuation.resume(returning:value)}
            })
        }
    }
    @MainActor func plannerCallAsyncJavaScript(_ body:String,arguments:[String:Any],in frame:WKFrameInfo?,in world:WKContentWorld,completionHandler:@escaping(Result<Any,Error>)->Void) {
        __callAsyncJavaScript(body,arguments:arguments,inFrame:frame,in:world,completionHandler:{value,error in
            if let error {completionHandler(.failure(error))}else{completionHandler(.success(value ?? NSNull()))}
        })
    }
}

#if targetEnvironment(macCatalyst)
// Keep the native title bar and the web toolbar in the same window mode.
private final class MacPlannerWebView: WKWebView {
    private var lastFullScreen: Bool?
    private weak var configuredScene: UIWindowScene?
    private var windowChrome: NSObject?

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        for name in ["NSWindowDidEnterFullScreenNotification", "NSWindowDidExitFullScreenNotification"] {
            NotificationCenter.default.addObserver(self, selector: #selector(windowModeChanged), name: Notification.Name(name), object: nil)
        }
    }
    required init?(coder: NSCoder) { fatalError("Use init(frame:configuration:)") }
    override func didMoveToWindow() {
        super.didMoveToWindow()
        DispatchQueue.main.async { [weak self] in
            self?.configureMacWindowChrome()
            self?.syncMacWindowChrome(force: true)
        }
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        DispatchQueue.main.async { [weak self] in self?.configureMacWindowChrome() }
        syncMacWindowChrome()
    }
    @objc private func windowModeChanged() {
        DispatchQueue.main.async { [weak self] in self?.syncMacWindowChrome(force: true) }
    }
    func configureMacWindowChrome() {
        guard let scene = window?.windowScene, let titlebar = scene.titlebar else { return }
        if configuredScene !== scene {
            configuredScene = scene
            titlebar.titleVisibility = .hidden
            // No native toolbar may cover the web controls or consume their mouse events.
            titlebar.toolbar = nil
            titlebar.separatorStyle = .none
            if let url = Bundle.main.builtInPlugInsURL?.appendingPathComponent("FlowWindowChrome.bundle"),
               let bundle = Bundle(url: url), bundle.load(),
               let type = bundle.principalClass as? NSObject.Type {
                windowChrome = type.perform(NSSelectorFromString("new"))?.takeRetainedValue() as? NSObject
            }
        }
        let scale = scene.effectiveGeometry.systemFrame.width / max(window?.bounds.width ?? 1, 1)
        windowChrome?.perform(NSSelectorFromString("configureWithTitle:centerY:"), with: "Flow", with: NSNumber(value: 46 * scale))
    }
    func syncMacWindowChrome(force: Bool = false) {
        guard let scene = window?.windowScene else { return }
        let fullScreen = scene.isFullScreen
        guard force || lastFullScreen != fullScreen else { return }
        lastFullScreen = fullScreen
        // Layout and full-screen notifications update only the web presentation.
        evaluateJavaScript("document.documentElement.dataset.macFullscreen='\(fullScreen)'")
    }
}
#endif

// A retained sign-in browser must not export its navigation buttons into the
// Planner window's AppKit title bar when Catalyst uses the Mac idiom.
@MainActor private func signInNavigationController(root: UIViewController) -> UINavigationController {
    let navigation = UINavigationController(rootViewController: root)
    #if targetEnvironment(macCatalyst)
    navigation.navigationBar.preferredBehavioralStyle = .pad
    #endif
    return navigation
}

struct PlannerWebView: UIViewRepresentable {
    @ObservedObject var model: PlannerModel
    func makeCoordinator() -> Coordinator { Coordinator(model: model) }
    func makeUIView(context: Context) -> WKWebView {
        let source = AppConfiguration.origin.absoluteString
        let previous = WidgetTaskControl.defaults.string(forKey: "widget-data-source")
        let legacyFixture = LocalReplicaStore.containsLegacyFixture || WidgetTimeOverrides.load().values.contains { $0.task.sourceEventId == "widget-test" || $0.task.id.hasPrefix("widget-test@") }
        if previous != nil && previous != source || legacyFixture {
            TaskFocusRules.clearAll()
            WidgetTaskControl.clear()
            WidgetTaskControl.defaults.removeObject(forKey: "feedback-account")
            if legacyFixture { _ = try? LocalReplicaStore.activate(nil) }
            _ = try? WidgetScheduleStore.save(.empty)
            WidgetCenter.shared.reloadAllTimelines()
        }
        WidgetTaskControl.defaults.set(source, forKey: "widget-data-source")
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "plannerNative")
        #if targetEnvironment(macCatalyst)
        config.userContentController.addUserScript(WKUserScript(source: "window.plannerNativeLiveChat=true;window.plannerNativeGmailAccounts=true;window.plannerNativeDesktop=true;window.plannerNativeScreenTime=false;window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=10;window.plannerNativeCodexCloudRelay=true;document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dataset.macApp='true';document.documentElement.dataset.macUnifiedToolbar='true';document.documentElement.dataset.edgeToEdge='true';const inset=document.createElement('style');inset.id='planner-native-safe-area';inset.textContent=':root[data-iphone-app=true] .app-shell{padding-top:env(safe-area-inset-top);box-sizing:border-box}';document.head.append(inset)});", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.defaultWebpagePreferences.preferredContentMode = .desktop
        #else
        config.userContentController.addUserScript(WKUserScript(source: "window.plannerNativeGmailAccounts=true;window.plannerNativeScreenTime=true;window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=10;window.plannerNativeCodexCloudRelay=true;document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dataset.iphoneApp='true';document.documentElement.dataset.edgeToEdge='true';const inset=document.createElement('style');inset.id='planner-native-safe-area';inset.textContent=':root[data-iphone-app=true] .app-shell{padding-top:env(safe-area-inset-top);box-sizing:border-box}';document.head.append(inset)});", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        config.userContentController.addUserScript(WKUserScript(source: """
            document.addEventListener('click', event => {
              const link = event.target instanceof Element && event.target.closest('a[href]');
              if (event.defaultPrevented || !link || link.hasAttribute('download') || !/^https?:/i.test(link.href)) return;
              if (link.origin === location.origin || localStorage.getItem('planner-open-links-in-browser') !== 'true') return;
              event.preventDefault();
              window.webkit.messageHandlers.plannerNative.postMessage({action:'openExternalLink',url:link.href}).catch(() => window.open(link.href, '_blank', 'noopener,noreferrer'));
            });
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: """
        let lastPlannerAppearance;
        function syncPlannerTheme() {
            const dark = document.documentElement.dataset.theme === 'dark';
            const eventEditorOpen = !!document.querySelector('.modal-backdrop');
            const appearance = `${dark}:${eventEditorOpen}`;
            if (appearance === lastPlannerAppearance) return;
            lastPlannerAppearance = appearance;
            window.webkit.messageHandlers.plannerNative.postMessage({action:'plannerTheme',dark,eventEditorOpen}).catch(()=>{});
        }
        document.addEventListener('DOMContentLoaded', () => {
            syncPlannerTheme();
            new MutationObserver(syncPlannerTheme).observe(document.body,{childList:true,subtree:true});
        });
        window.addEventListener('planner-theme-refresh', syncPlannerTheme);
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestSignedRelayDiagnostics") {
            config.userContentController.addUserScript(WKUserScript(source: """
            const originalPlannerFetch=window.fetch;window.fetch=async(...args)=>{try{return await originalPlannerFetch(...args)}catch(error){const path=new URL(typeof args[0]==='string'?args[0]:args[0].url,location.href).pathname;window.webkit.messageHandlers.plannerNative.postMessage({action:'relayNetworkDiagnostic',path,message:String(error).slice(0,300)}).catch(()=>{});throw error}};
            """,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestRelayFileMatrix"), let group=ProcessInfo.processInfo.environment["PLANNER_TEST_FILE_GROUP"], ["documents","media"].contains(group), let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first, let data=try? Data(contentsOf:folder.appendingPathComponent("RelayFileMatrix-"+group+".json")), let fixtures=String(data:data,encoding:.utf8) {
            let script="""
            const relayFixtures=\(fixtures);
            document.addEventListener('DOMContentLoaded',()=>{const button=document.createElement('button');button.textContent='Attach matrix test';button.type='button';button.style.cssText='background:white;color:black;position:relative;z-index:100000';button.onclick=()=>{const input=document.querySelector('.subscription-compose input[type=file]');if(!input)return;const transfer=new DataTransfer();for(const f of relayFixtures){const binary=atob(f.data),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));transfer.items.add(new File([bytes],f.name,{type:f.mime}))}input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));button.remove()};const mount=()=>{const form=document.querySelector('.subscription-compose');if(form&&!form.contains(button))form.prepend(button)};new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});mount()});
            """
            config.userContentController.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestRelayCSV") {
            config.userContentController.addUserScript(WKUserScript(source: """
            document.addEventListener('DOMContentLoaded',()=>{const button=document.createElement('button');button.textContent='Attach CSV test';button.type='button';button.style.cssText='background:white;color:black;position:relative;z-index:100000';button.onclick=()=>{const input=document.querySelector('.subscription-compose input[type=file]');if(!input)return;const transfer=new DataTransfer();transfer.items.add(new File([['kind,value','relay,INPUT-7319',''].join(String.fromCharCode(10))],'relay-check.csv',{type:'text/csv'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));};const mount=()=>{const form=document.querySelector('.subscription-compose');if(form&&!form.contains(button))form.prepend(button)};new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});mount()});
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestFixture"), ["127.0.0.1", "localhost"].contains(AppConfiguration.origin.host ?? ""), let url = Bundle.main.url(forResource: "UITestFixture", withExtension: "js"), let script = try? String(contentsOf: url, encoding: .utf8) {
            if ProcessInfo.processInfo.arguments.contains("-UITestWidgets") { WidgetTaskControl.clear() }
            let fixture = (ProcessInfo.processInfo.arguments.contains("-UITestSignedIn") ? "globalThis.__plannerFixtureSignedIn=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestResumeSync") ? "globalThis.__plannerFixtureResumeSync=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestFocusZoom") ? "globalThis.__plannerFixtureFocusZoom=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestWidgets") ? "globalThis.__plannerFixtureWidgets=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestTaskFocusAll") ? "globalThis.__plannerFixtureTaskFocus=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestTaskFocusFuture") ? "globalThis.__plannerFixtureTaskFocusFuture=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestFreeTime") ? "globalThis.__plannerFixtureFreeTime=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestNextWidgetTask") ? "globalThis.__plannerFixtureNextWidgetTask=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestAtomicWidgetPlan") ? "globalThis.__plannerFixtureAtomicWidgetPlan=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestSourceAlerts") ? "globalThis.__plannerFixtureSourceAlerts=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestResetSourceAlerts") ? "globalThis.__plannerFixtureResetSourceAlerts=true;" : "") + (ProcessInfo.processInfo.arguments.contains("-UITestNotifications") ? "globalThis.__plannerFixtureNotifications=true;" : "") + script
            if ProcessInfo.processInfo.arguments.contains("-UITestBlankPageOnce") {
                config.userContentController.addUserScript(WKUserScript(source: "globalThis.__plannerFixtureBlankToken='" + UUID().uuidString + "';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
            config.userContentController.addUserScript(WKUserScript(source: fixture, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        #if targetEnvironment(macCatalyst)
        let web = MacPlannerWebView(frame: .zero, configuration: config)
        #else
        let web = WKWebView(frame: .zero, configuration: config)
        #endif
        web.accessibilityIdentifier = "plannerWebView"
        #if targetEnvironment(macCatalyst)
        web.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"
        if #available(macCatalyst 26.0, *) { web.scrollView.topEdgeEffect.isHidden = true }
        #endif
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.keyboardDismissMode = .interactive
        web.isOpaque = false
        web.backgroundColor = model.backgroundColor
        web.scrollView.backgroundColor = model.backgroundColor
        web.underPageBackgroundColor = model.backgroundColor
        context.coordinator.webView = web
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestSelectComposer") {
            let select=UIButton(type:.system);select.setTitle("Select draft",for:.normal);select.accessibilityIdentifier="Select QA composer";select.translatesAutoresizingMaskIntoConstraints=false;web.addSubview(select)
            NSLayoutConstraint.activate([select.topAnchor.constraint(equalTo:web.safeAreaLayoutGuide.topAnchor,constant:4),select.leadingAnchor.constraint(equalTo:web.leadingAnchor,constant:8),select.widthAnchor.constraint(equalToConstant:100),select.heightAnchor.constraint(equalToConstant:30)])
            select.addTarget(context.coordinator,action:#selector(Coordinator.selectQAComposer),for:.touchUpInside)
        }
        #endif
        context.coordinator.authentication = NativeAuthentication(webView: web)
        model.reload = { [weak web, weak coordinator = context.coordinator] in
            guard let web else { return }
            coordinator?.lastRecovery = nil
            web.load(URLRequest(url: AppConfiguration.origin, cachePolicy: .reloadIgnoringLocalCacheData))
        }
        model.resume = { [weak web, weak coordinator = context.coordinator] in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                guard let web else { return }
                coordinator?.checkPage(web, notifyFocus: true)
            }
        }
        web.load(URLRequest(url: AppConfiguration.origin, cachePolicy: .reloadIgnoringLocalCacheData))
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {
        web.backgroundColor = model.backgroundColor
        web.scrollView.backgroundColor = model.backgroundColor
        web.underPageBackgroundColor = model.backgroundColor
    }
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "plannerNative", contentWorld: .page)
        coordinator.hideScreenTime()
        coordinator.clearChatGPT()
        web.stopLoading(); web.navigationDelegate = nil; web.uiDelegate = nil
    }
    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, WKDownloadDelegate {
        let model: PlannerModel
        weak var webView: WKWebView?
        var authentication: NativeAuthentication?
        var chatGPTPortal: UINavigationController?
        func clearChatGPT() {
            liveChatRect=nil
            (chatGPTPortal?.viewControllers.first as? PlannerChatGPTPortal)?.browser?.stopLoading()
            chatGPTPortal?.dismiss(animated: false)
            chatGPTPortal?.willMove(toParent: nil); chatGPTPortal?.view.removeFromSuperview(); chatGPTPortal?.removeFromParent()
            chatGPTPortal = nil; chatGPTAccount = nil
        }
        var liveChatRect: CGRect?
        func hideLiveChat() {
            liveChatRect=nil
            (chatGPTPortal?.viewControllers.first as? PlannerChatGPTPortal)?.setLiveEmbedded(false)
            parkRelay()
        }
        func showLiveChat(controller:PlannerChatGPTPortal,rect:CGRect) throws {
            guard let nav=chatGPTPortal,let web=webView,let parent=web.window?.rootViewController,nav.presentingViewController == nil else{throw NativeError("Close sign-in before opening live chat.")}
            let attached=nav.parent === parent && nav.view.superview === parent.view
            if !attached {
                if nav.parent != nil {nav.willMove(toParent:nil);nav.view.removeFromSuperview();nav.removeFromParent()}
                parent.addChild(nav);parent.view.addSubview(nav.view);nav.didMove(toParent:parent)
            }
            liveChatRect=rect
            let frame=web.convert(rect,to:parent.view)
            if nav.view.frame != frame {UIView.performWithoutAnimation{nav.view.frame=frame;nav.view.layoutIfNeeded()}}
            nav.view.alpha=1;nav.view.isUserInteractionEnabled=true;nav.view.accessibilityElementsHidden=false
            controller.setLiveEmbedded(true)
        }
        var openedChatGPTForTest = false
        var chatGPTAccount: String?
        func relay(account: String) throws -> PlannerChatGPTPortal {
            guard account == WidgetTaskControl.defaults.string(forKey: "feedback-account"), !account.isEmpty else { throw NativeError("Sign into Planner first.") }
            if chatGPTAccount != account || chatGPTPortal == nil {
                chatGPTPortal?.willMove(toParent: nil); chatGPTPortal?.view.removeFromSuperview(); chatGPTPortal?.removeFromParent()
                let controller = PlannerChatGPTPortal(account: account)
                let nav = signInNavigationController(root: controller)
                nav.modalPresentationStyle = .fullScreen
                controller.onLiveConnect = { [weak self,weak controller] in
                    guard let self,let chatId=controller?.loadedChat else{return}
                    self.hideLiveChat()
                    let payload:[String:Any] = ["account":account,"chatId":chatId]
                    if let data=try? JSONSerialization.data(withJSONObject:payload),let json=String(data:data,encoding:.utf8){self.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('planner-live-chat-connect',{detail:"+json+"}))",completionHandler:nil)}
                }
                controller.onClose = { [weak self, weak nav, weak controller] in
                    let gmail = controller?.gmailAccountManagement == true
                    let emails = controller?.gmailObservedAccounts ?? []
                    controller?.gmailAccountManagement = false
                    nav?.dismiss(animated: true) {
                        self?.parkRelay()
                        self?.webView?.evaluateJavaScript("window.dispatchEvent(new Event('planner-native-session-closed'))",completionHandler:nil)
                        if gmail, let data=try? JSONSerialization.data(withJSONObject:emails), let json=String(data:data,encoding:.utf8) { self?.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('planner-gmail-accounts-closed',{detail:{emails:"+json+"}}))", completionHandler:nil) }
                    }
                }
                chatGPTPortal = nav; chatGPTAccount = account
                parkRelay()
            }
            let controller = chatGPTPortal!.viewControllers[0] as! PlannerChatGPTPortal
            controller.loadViewIfNeeded()
            return controller
        }
        func attachRelayForRun() {
            if relayOperationActive {(chatGPTPortal?.viewControllers.first as? PlannerChatGPTPortal)?.isNavigatingForRelay=true}
            guard let nav = chatGPTPortal, nav.parent == nil, nav.presentingViewController == nil, let web = webView, let parent = web.window?.rootViewController else { return }
            parent.addChild(nav); web.insertSubview(nav.view, at: 0); nav.didMove(toParent: parent)
            nav.view.frame = web.bounds; nav.view.alpha = 1; nav.view.isUserInteractionEnabled = false; nav.view.accessibilityElementsHidden = true
            // The visible Planner web view covers this browser. Keep full opacity
            // so WebKit continues rendering Work turns and file-download workers.
            nav.view.layoutIfNeeded()
        }
        func parkRelay() {
            if liveChatRect != nil,let nav=chatGPTPortal,nav.presentingViewController == nil,nav.parent != nil {return}
            (chatGPTPortal?.viewControllers.first as? PlannerChatGPTPortal)?.isNavigatingForRelay=false
            guard let nav = chatGPTPortal, let web = webView, nav.presentingViewController == nil else { return }
            if nav.parent == nil && nav.viewIfLoaded?.isUserInteractionEnabled == false { return }
            // Keep the relay retained but outside the visible view tree. A nested
            // WKWebView can steal keyboard focus and leak hidden accessibility nodes.
            if nav.parent != nil { nav.willMove(toParent: nil); nav.view.removeFromSuperview(); nav.removeFromParent() }
            nav.loadViewIfNeeded(); nav.view.frame = web.bounds
            nav.view.isUserInteractionEnabled = false; nav.view.accessibilityElementsHidden = true
            let controller = nav.viewControllers.first
            controller?.loadViewIfNeeded(); controller?.view.frame = nav.view.bounds
            controller?.view.layoutIfNeeded()
            (controller as? PlannerChatGPTPortal)?.setInteractive(false)
            (controller as? PlannerChatGPTPortal)?.endSiteSignIn()
        }
        var clientControlTestStarted = false
        var relayOperationActive = false
        var screenTimeHost: UIHostingController<ScreenTimeView>?
        weak var taskScreenTimeHost: UIViewController?
        func showScreenTimeSetup() throws {
            guard WidgetTaskControl.defaults.string(forKey: "feedback-account") != nil, let parent = webView?.window?.rootViewController else { throw NativeError("Sign in before setting up Screen Time.") }
            guard parent.presentedViewController == nil else { throw NativeError("Close the current menu first.") }
            let host = UIHostingController(rootView: ScreenTimeView(guided: true, onSetupChanged: { [weak self] in
                self?.webView?.evaluateJavaScript("window.dispatchEvent(new Event('plannerScreenTimeChanged'))", completionHandler: nil)
            }))
            screenTimeHost = host
            host.modalPresentationStyle = .pageSheet
            host.sheetPresentationController?.detents = [.large()]
            host.sheetPresentationController?.prefersGrabberVisible = true
            parent.present(host, animated: true)
        }
        func hideScreenTime() {
            if screenTimeHost?.presentingViewController != nil { screenTimeHost?.dismiss(animated: false) }
            if screenTimeHost?.presentedViewController != nil { screenTimeHost?.dismiss(animated: false) }
            screenTimeHost?.willMove(toParent: nil)
            screenTimeHost?.view.removeFromSuperview()
            screenTimeHost?.removeFromParent()
            screenTimeHost = nil
        }
        func showScreenTime(in rect: CGRect) {
            guard let web = webView, let parent = web.window?.rootViewController else { return }
            if screenTimeHost == nil {
                let host = UIHostingController(rootView: ScreenTimeView())
                host.view.backgroundColor = .systemGroupedBackground
                parent.addChild(host)
                web.addSubview(host.view)
                host.didMove(toParent: parent)
                screenTimeHost = host
            }
            screenTimeHost?.view.frame = rect
            if let view = screenTimeHost?.view { web.bringSubviewToFront(view) }
        }
        var lastRecovery: Date?
        #if DEBUG
        @objc func selectQAComposer() {
            webView?.becomeFirstResponder()
            webView?.evaluateJavaScript("(()=>{const box=document.querySelector('#subscription-message');if(box&&!box.disabled){box.focus();box.setSelectionRange(0,box.value.length)}})()",completionHandler:nil)
        }
        #endif
        func checkPage(_ web: WKWebView, notifyFocus: Bool = false) {
            let script = "(() => { if (\(notifyFocus ? "true" : "false")) window.dispatchEvent(new Event('focus')); return location.pathname !== '/' || document.readyState === 'loading' || Boolean(document.getElementById('root')?.childElementCount); })()"
            web.evaluateJavaScript(script) { [weak self, weak web] value, error in
                guard let self, let web else { return }
                if error != nil || value as? Bool != true { self.recover(web) }
            }
        }
        func recover(_ web: WKWebView) {
            if let lastRecovery, Date().timeIntervalSince(lastRecovery) < 30 {
                model.loading = false
                model.error = "Planner couldn't finish loading. Try again to reload your saved plan."
                return
            }
            lastRecovery = Date(); model.error = nil; model.loading = true
            web.load(URLRequest(url: AppConfiguration.origin, cachePolicy: .reloadIgnoringLocalCacheData))
        }
        var downloads: [ObjectIdentifier: URL] = [:]
        init(model: PlannerModel) { self.model = model }
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, AppConfiguration.isPlanner(url),
                  let body = message.body as? [String: Any], let action = body["action"] as? String else { replyHandler(nil, "Untrusted native bridge request."); return }
            Task { @MainActor in
                do {
                    switch action {
                    case "plannerTheme":
                        guard let dark = body["dark"] as? Bool else { throw NativeError("Invalid theme.") }
                        model.eventEditorOpen = body["eventEditorOpen"] as? Bool ?? false
                        model.darkMode = dark
                        UserDefaults.standard.set(dark, forKey: "planner-dark-mode")
                    #if DEBUG
                    case "relayNetworkDiagnostic":
                        if ProcessInfo.processInfo.arguments.contains("-UITestSignedRelayDiagnostics"), let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first {
                            let value=["path":body["path"] as? String ?? "", "message":body["message"] as? String ?? ""]
                            if let data=try? JSONSerialization.data(withJSONObject:value){try? data.write(to:folder.appendingPathComponent("RelayNetworkFailure.json"),options:.atomic)}
                        }
                        replyHandler(["ok":true],nil);return
                    #endif
                    case "plannerClientScreenTime":
                        guard let account=body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey:"feedback-account"), let command=body["command"] as? [String:Any], let key=body["receiptKey"] as? String, let issued=body["issuedAt"] as? String else { throw NativeError("Sign into the same Planner account first.") }
                        if command["action"] as? String == "screen_time_pick_apps" {
                            if screenTimeHost?.view.window == nil { try showScreenTimeSetup() }
                            try await Task.sleep(for: .milliseconds(400))
                        }
                        replyHandler(try await PlannerClientScreenTime.run(account:account,command:command,key:key,issued:issued),nil);return
                    case "taskNotificationPermission":
                        replyHandler(try await PlannerTaskNotifications.shared.requestPermission(), nil); return
                    case "taskNotificationStatus":
                        replyHandler(await PlannerTaskNotifications.shared.status(), nil); return
                    case "taskNotificationSettings":
                        guard let account = body["account"] as? String, let value = body["settings"], JSONSerialization.isValidJSONObject(value) else { throw NativeError("Missing notification settings.") }
                        let options = try JSONDecoder().decode(TaskNotificationOptions.self, from: JSONSerialization.data(withJSONObject: value))
                        try await PlannerTaskNotifications.shared.configure(account: account, options: options)
                    case "chatGPTMCPSettings", "chatGPTLiveChat", "chatGPTPortal", "chatGPTGmailAccounts", "chatGPTSiteSignIn", "chatGPTRelayStatus", "chatGPTRelaySend", "chatGPTRelayResume", "chatGPTRelayStop", "chatGPTRelayDraft", "chatGPTRelayClearDraft", "chatGPTRelayDownload", "chatGPTRelayMirror", "chatGPTRelayModel", "chatGPTRelayFind":
                        guard let account = body["account"] as? String else { throw NativeError("Sign into Planner first.") }
                        let controller = try relay(account: account)
                        if action == "chatGPTLiveChat" || action == "chatGPTMCPSettings" {
                            if body["visible"] as? Bool != true {hideLiveChat();replyHandler(["ok":true],nil);return}
                            guard let rect=body["rect"] as? [String:Double],let x=rect["x"],let y=rect["y"],let width=rect["width"],let height=rect["height"],let viewport=body["viewportWidth"] as? Double,viewport>0,width>0,height>0,[x,y,width,height,viewport].allSatisfy({$0.isFinite}),let web=webView else{throw NativeError("Live chat bounds are unavailable.")}
                            let setup=action == "chatGPTMCPSettings",starting=setup && !controller.mcpSetupMode
                            if setup {guard !relayOperationActive,controller.pendingChat == nil else{throw NativeError("Finish the current reply before connecting Planner MCP.")};controller.mcpSetupMode=true}
                            else {guard let chatId=body["chatId"] as? String,let url=body["url"] as? String else{throw NativeError("Choose a linked Codex chat.")};let restore=controller.mcpSetupMode;controller.endMCPSetup();try controller.prepareWebsiteView(chatId:chatId,providerURL:url,forceRestore:restore)}
                            let scale=web.bounds.width/CGFloat(viewport)
                            try showLiveChat(controller:controller,rect:CGRect(x:CGFloat(x)*scale,y:CGFloat(y)*scale,width:CGFloat(width)*scale,height:CGFloat(height)*scale))
                            if starting {replyHandler(try await controller.openMCPSetup(),nil)}
                            else {replyHandler(["ok":true,"stage":controller.mcpSetupStage],nil)}
                            return
                        }
                        if action == "chatGPTRelayStatus" {
                            if !controller.documentCommitted && controller.pendingChat == nil && chatGPTPortal?.presentingViewController == nil { attachRelayForRun() }
                            var state = try await controller.relayStatus(peek:body["peek"] as? Bool == true); state["chatId"] = controller.loadedChat
                            if !relayOperationActive && ((state["ready"] as? Bool == true && controller.pendingChat == nil) || state["phase"] as? String == "completed" || state["phase"] as? String == "attention") { parkRelay() }
                            replyHandler(state, nil); return
                        }
                        if action == "chatGPTRelayModel" {
                            guard !relayOperationActive, controller.pendingChat == nil, chatGPTPortal?.presentingViewController == nil else { throw NativeError("Finish the current reply or secure sign-in before changing models.") }
                            relayOperationActive = true; attachRelayForRun(); defer { relayOperationActive = false; parkRelay() }
                            replyHandler(try await controller.modelMenu(operation:body["operation"] as? String ?? "open",id:body["id"] as? String,value:body["value"] as? Int,url:body["url"] as? String,newChat:body["newChat"] as? Bool ?? false),nil);return
                        }
                        if action == "chatGPTRelayFind" {
                            guard !relayOperationActive,controller.pendingChat == nil,chatGPTPortal?.presentingViewController == nil,let title=body["title"] as? String,!title.isEmpty,title.count<=120 else {throw NativeError("Finish the current reply or sign-in before syncing chats.")}
                            relayOperationActive=true;attachRelayForRun();defer{relayOperationActive=false;parkRelay()}
                            let url=try await controller.findTestConversation(title:title)
                            replyHandler(["url":url as Any? ?? NSNull()],nil);return
                        }
                        if action == "chatGPTRelayMirror" {
                            guard !relayOperationActive, chatGPTPortal?.presentingViewController == nil else { throw NativeError("Return to Planner and wait for the current operation before syncing chats.") }
                            guard let url = body["url"] as? String else { throw NativeError("Choose a linked conversation.") }
                            relayOperationActive = true; attachRelayForRun(); defer { relayOperationActive = false; parkRelay() }
                            replyHandler(try await controller.mirrorConversation(url: url, patch: body["patch"] as? [String: Any] ?? [:], expected: body["expected"] as? [String: Any]), nil); return
                        }
                        if action == "chatGPTRelayDraft" { replyHandler(try await controller.inspectDraft(), nil); return }
                        if action == "chatGPTRelayClearDraft" {
                            guard let expected = body["expected"] as? String else { throw NativeError("Read the draft before clearing it.") }
                            relayOperationActive = true; attachRelayForRun(); defer { relayOperationActive = false; parkRelay() }
                            try await controller.clearDraft(expected: expected); replyHandler(["ok": true], nil); return
                        }
                        if action == "chatGPTRelayDownload" {
                            guard let key = body["key"] as? String, key.count <= 150, key.range(of: #"^[A-Za-z0-9_-]+(?::[0-9]{1,3})?$"#, options: .regularExpression) != nil else { throw NativeError("Choose a response file.") }
                            relayOperationActive = true; attachRelayForRun(); defer { relayOperationActive = false; parkRelay() }
                            replyHandler(try await controller.downloadResponse(key: key, providerURL: body["url"] as? String, expectedReply: body["reply"] as? String), nil); return
                        }
                        if action == "chatGPTRelayResume" {
                            guard let chatId=body["chatId"] as? String,UUID(uuidString:chatId) != nil,let turnId=body["turnId"] as? String,UUID(uuidString:turnId) != nil else{throw NativeError("Choose an existing request receipt.")}
                            relayOperationActive=true;defer{relayOperationActive=false};attachRelayForRun()
                            do {replyHandler(try await controller.resume(chatId:chatId,turnId:turnId,providerURL:body["url"] as? String),nil)}catch{parkRelay();throw error};return
                        }
                        if action == "chatGPTRelaySend" {
                            guard let text = body["text"] as? String, let chatId = body["chatId"] as? String, UUID(uuidString: chatId) != nil, !text.isEmpty, text.count <= 100000 else { throw NativeError("Choose a chat and enter a message.") }
                            relayOperationActive = true; defer { relayOperationActive = false }
                            attachRelayForRun()
                            do { try await controller.send(text: text, chatId: chatId, files: body["files"] as? [[String: Any]] ?? [], providerURL: body["url"] as? String, workMode: body["work"] as? Bool == true, codexCloud: body["mode"] as? String == "codex-cloud", context: body["context"] as? String ?? "", turnId:body["turnId"] as? String, conversationTitle:body["title"] as? String,direct:body["direct"] as? Bool == true) } catch { parkRelay(); throw error }
                            replyHandler(["ok": true, "url": controller.conversationLink(chatId: chatId) as Any? ?? NSNull()], nil); return
                        }
                        if action == "chatGPTRelayStop" { try await controller.stopRelay(); parkRelay(); replyHandler(["ok": true], nil); return }
                        if liveChatRect != nil {hideLiveChat()}
                        guard let parent = webView?.window?.rootViewController, let portal = chatGPTPortal else { throw NativeError("The ChatGPT session is unavailable.") }
                        if parent.presentedViewController === portal { replyHandler(["ok":true,"alreadyOpen":true],nil);return }
                        guard parent.presentedViewController == nil else { throw NativeError("Close the current menu first.") }
                        if action == "chatGPTGmailAccounts" {
                            guard !relayOperationActive else { throw NativeError("Wait for the current ChatGPT request to finish.") }
                            try controller.openGmailAccounts()
                        }
                        if let chatId = body["chatId"] as? String {
                            try controller.prepareWebsiteView(chatId: chatId, providerURL: body["url"] as? String)
                        }
                        portal.willMove(toParent: nil); portal.view.removeFromSuperview(); portal.removeFromParent()
                        portal.view.alpha = 1; portal.view.isUserInteractionEnabled = true; portal.view.accessibilityElementsHidden = false
                        controller.returnAfterAuthentication = body["intent"] as? String == "connect"
                        controller.returnAfterWebsiteInteraction = body["intent"] as? String == "interaction"
                        if action == "chatGPTSiteSignIn" {
                            controller.beginSiteSignIn();controller.returnAfterWebsiteInteraction = true
                            portal.modalPresentationStyle = .pageSheet
                            portal.sheetPresentationController?.detents = [.large()]
                            portal.sheetPresentationController?.prefersGrabberVisible = true
                        } else { controller.endSiteSignIn();portal.modalPresentationStyle = .fullScreen }
                        controller.setInteractive(true)
                        parent.present(portal, animated: true)
                    case "localReplicaAccount":
                        let account = body["account"] as? String
                        let changed = account != WidgetTaskControl.defaults.string(forKey: "feedback-account")
                        if changed { ScreenTimeModel().stop(); FocusShieldRules.defaults.removeObject(forKey: "focusSelection"); FocusShieldRules.defaults.removeObject(forKey: "focusBlockPolicy"); clearChatGPT(); TaskFocusRules.clearAll(); taskScreenTimeHost?.dismiss(animated: false); WidgetTaskControl.clear() }
                        WidgetTaskControl.defaults.set(account, forKey: "feedback-account")
                        #if DEBUG
                        if account != nil, !clientControlTestStarted, ProcessInfo.processInfo.arguments.contains("-UITestCurrentPlace") {
                            clientControlTestStarted = true
                            FocusLocationController.shared.useCurrentPlace { place in
                                let result: [String: Any] = ["found":place != nil, "valid":place?.isValid ?? false, "error":FocusLocationController.shared.error ?? ""]
                                if let data = try? JSONSerialization.data(withJSONObject: result), let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first { try? data.write(to: folder.appendingPathComponent("CurrentPlaceQA.json"), options: .atomic) }
                            }
                        }
                        if let account,!clientControlTestStarted,ProcessInfo.processInfo.arguments.contains("-UITestClientControls") {
                            clientControlTestStarted=true
                            Task { @MainActor in
                                let result=await PlannerClientScreenTime.verify(account:account)
                                if let data=try? JSONSerialization.data(withJSONObject:result),let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first {try? data.write(to:folder.appendingPathComponent("ClientControlsQA.json"),options:.atomic)}
                            }
                        }
                        if let account, !openedChatGPTForTest, ProcessInfo.processInfo.arguments.contains("-PlannerOpenChatGPT") {
                            openedChatGPTForTest = true
                            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                                guard let self, let parent = self.webView?.window?.rootViewController, parent.presentedViewController == nil, let _ = try? self.relay(account: account), let nav = self.chatGPTPortal else { return }
                                nav.willMove(toParent: nil); nav.view.removeFromSuperview(); nav.removeFromParent(); nav.view.alpha = 1; nav.view.isUserInteractionEnabled = true; nav.view.accessibilityElementsHidden = false; (nav.viewControllers.first as? PlannerChatGPTPortal)?.setInteractive(true); (nav.viewControllers.first as? PlannerChatGPTPortal)?.returnAfterAuthentication = ProcessInfo.processInfo.arguments.contains("-UITestReturnChatGPTOnReady"); if ProcessInfo.processInfo.arguments.contains("-PlannerOpenSiteSignIn") {(nav.viewControllers.first as? PlannerChatGPTPortal)?.beginSiteSignIn();nav.modalPresentationStyle = .pageSheet}; parent.present(nav, animated: true)
                            }
                        }
                        #endif
                        if account == nil { hideScreenTime() }
                        let replicaChanged = try LocalReplicaStore.activate(account)
                        if changed || replicaChanged {
                            WidgetTaskControl.clear()
                            try WidgetScheduleStore.save(.empty)
                            WidgetCenter.shared.reloadAllTimelines()
                            await PlannerTaskNotifications.shared.refresh()
                        }
                    case "localReplica":
                        guard let account = body["account"] as? String, let kind = body["kind"] as? String,
                              let savedAt = body["savedAt"] as? Double, let payload = body["data"], JSONSerialization.isValidJSONObject(payload) else { throw NativeError("Missing local copy data.") }
                        try LocalReplicaStore.save(account: account, kind: kind, savedAt: savedAt, payload: payload)
                    case "tagScreenTime":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account"), let tag = body["tag"] as? [String: Any], let id = tag["id"] as? String, !id.isEmpty, id.count <= 200, let title = tag["name"] as? String, !title.isEmpty, title.count <= 300, let parent = webView?.window?.rootViewController else { throw NativeError("Sign in and choose a tag first.") }
                        guard parent.presentedViewController == nil else { throw NativeError("Close the current menu before opening tag blocking.") }
                        let host = UIHostingController(rootView: TagScreenTimeView(account: account, tagId: id, title: title))
                        taskScreenTimeHost = host; parent.present(host, animated: true)
                    case "taskScreenTime":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account"), let payload = body["task"], JSONSerialization.isValidJSONObject(payload), let parent = webView?.window?.rootViewController else { throw NativeError("Sign in to open task blocking.") }
                        let task = try JSONDecoder().decode(TaskFocusWindow.self, from: JSONSerialization.data(withJSONObject: payload))
                        guard task.valid else { throw NativeError("This task has invalid times. Refresh the calendar.") }
                        guard parent.presentedViewController == nil else { throw NativeError("Close the current menu before opening task blocking.") }
                        let host = UIHostingController(rootView: TaskScreenTimeView(account: account, task: task))
                        taskScreenTimeHost = host
                        parent.present(host, animated: true)
                    case "screenTimeStatus":
                        guard let account = WidgetTaskControl.defaults.string(forKey: "feedback-account"), !account.isEmpty else { throw NativeError("Sign in to view Screen Time setup.") }
                        let location = FocusLocationController.shared
                        replyHandler(["completed": FocusShieldRules.defaults.bool(forKey: "focus-setup-complete:" + account), "authorized": ScreenTimeModel().authorized, "groups": FocusAppGroups.read(account).map { ["id":$0.id,"name":$0.name] }, "location": location.enabled ? (location.place?.name ?? "Choose a location") : NSNull()], nil)
                        return
                    case "screenTimeSetup":
                        try showScreenTimeSetup()
                    case "screenTimePanel":
                        guard body["visible"] as? Bool == true else { hideScreenTime(); replyHandler(["ok": true], nil); return }
                        guard let bounds = body["rect"] as? [String: Double],
                              let x = bounds["x"], let y = bounds["y"], let width = bounds["width"], let height = bounds["height"],
                              [x, y, width, height].allSatisfy({ $0.isFinite }), width > 0, height > 0,
                              let web = self.webView else { throw NativeError("Screen Time layout is unavailable.") }
                        let rect = CGRect(x: x, y: y, width: width, height: height).intersection(web.bounds)
                        if rect.isNull || rect.isEmpty { hideScreenTime() } else { showScreenTime(in: rect) }
                    case "widgetDeliverySession":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account"), let token = body["token"] as? String, !token.isEmpty else { throw NativeError("Sign in before enabling widget delivery.") }
                        var deliveryOrigin = AppConfiguration.origin.absoluteString
                        #if DEBUG
                        if ProcessInfo.processInfo.arguments.contains("-UITestFixture"), let raw = ProcessInfo.processInfo.environment["AI_PLANNER_WIDGET_TEST_ORIGIN"], let url = URL(string: raw), url.scheme == "http", url.host == "127.0.0.1" { deliveryOrigin = raw }
                        #endif
                        try WidgetBackgroundDelivery.configure(token: token, account: account, origin: deliveryOrigin)
                    case "taskFeedbackDelivery":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account"), let id = body["id"] as? String else { throw NativeError("Your account changed.") }
                        replyHandler(WidgetTaskControl.defaults.string(forKey: "widget-delivery:" + id) as Any? ?? NSNull(), nil)
                        return
                    case "taskFeedback":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account") else { replyHandler(NSNull(), nil); return }
                        if let data = WidgetTaskControl.defaults.data(forKey: "task-feedback") {
                            replyHandler(try JSONSerialization.jsonObject(with: data), nil)
                        } else { replyHandler(NSNull(), nil) }
                        return
                    case "taskFeedbackApplied":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account") else { throw NativeError("Your account changed.") }
                        if let feedback = WidgetTaskControl.pending(), feedback.id == body["id"] as? String {
                            WidgetTaskControl.defaults.removeObject(forKey: WidgetTaskControl.key(feedback.task))
                            WidgetCenter.shared.reloadAllTimelines()
                        }
                    case "ackTaskFeedback":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account") else { throw NativeError("Your account changed.") }
                        if let data = WidgetTaskControl.defaults.data(forKey: "task-feedback"),
                           let feedback = try? JSONDecoder().decode(WidgetTaskFeedback.self, from: data), feedback.id == body["id"] as? String {
                            if body["discard"] as? Bool == true { WidgetTimeOverrides.remove(feedback.id) }
                            WidgetTaskControl.defaults.removeObject(forKey: "task-feedback")
                            WidgetTaskControl.defaults.removeObject(forKey: WidgetTaskControl.key(feedback.task))
                            WidgetCenter.shared.reloadAllTimelines()
                        }
                    case "widgetStatus":
                        let schedule = WidgetScheduleStore.load()
                        replyHandler(["available": WidgetScheduleStore.file != nil, "generatedAt": schedule.generatedAt, "validUntil": schedule.validUntil, "eventCount": schedule.events.count, "currentTask": schedule.current(at: Date())?.title ?? ""], nil)
                        return
                    case "reloadWidgets": WidgetCenter.shared.reloadAllTimelines()
                    case "widgetSchedule":
                        guard let account = body["account"] as? String, account == WidgetTaskControl.defaults.string(forKey: "feedback-account") else { throw NativeError("Widget account changed. Refresh your current plan.") }
                        guard let payload = body["schedule"], JSONSerialization.isValidJSONObject(payload) else { throw NativeError("Missing widget schedule.") }
                        let data = try JSONSerialization.data(withJSONObject: payload)
                        guard data.count <= 2 * 1024 * 1024 else { throw NativeError("Widget schedule is too large.") }
                        let schedule = try WidgetSchedule.decode(data)
                        let focusWindows: [TaskFocusWindow]
                        if let raw=(payload as? [String:Any])?["focusWindows"] {focusWindows=try JSONDecoder().decode([TaskFocusWindow].self,from:JSONSerialization.data(withJSONObject:raw))}
                        else {focusWindows=schedule.events.map {TaskFocusWindow(id:$0.id,sourceEventId:$0.sourceEventId ?? $0.id,title:$0.title,start:$0.start,end:$0.end)}}
                        guard focusWindows.allSatisfy({$0.valid}) else {throw NativeError("Invalid Screen Time calendar windows.")}
                        TaskFocusRules.sync(windows:focusWindows,from:schedule.generatedAt,until:schedule.validUntil,account:account)
                        if try WidgetScheduleStore.save(schedule) { WidgetCenter.shared.reloadAllTimelines() }
                        await PlannerTaskNotifications.shared.refresh()
                    case "clearWidgetSchedule":
                        if try WidgetScheduleStore.save(.empty) { WidgetCenter.shared.reloadAllTimelines() }
                        await PlannerTaskNotifications.shared.refresh()
                    case "googleSignIn": try await authentication?.signIn()
                    case "googleConnection":
                        guard let raw = body["url"] as? String, let url = URL(string: raw) else { throw NativeError("Missing connection URL.") }
                        try await authentication?.connectGoogle(url)
                    case "whoopConnection":
                        guard let raw = body["url"] as? String, let url = URL(string: raw), let authentication else { throw NativeError("Missing WHOOP connection URL.") }
                        try await authentication.connectWhoop(url)
                    case "openExternalLink":
                        guard let raw = body["url"] as? String, let url = URL(string: raw),
                              ["https", "http"].contains(url.scheme ?? "") else { throw NativeError("Invalid web address.") }
                        guard await UIApplication.shared.open(url) else { throw NativeError("Could not open browser.") }
                    case "downloadText":
                        guard let text = body["text"] as? String, let name = body["name"] as? String, let data = text.data(using: .utf8), data.count <= 30 * 1024 * 1024 else { throw NativeError("File is missing or too large to share.") }
                        let url = try destination(name)
                        try data.write(to: url, options: [.atomic, .completeFileProtection])
                        model.sharedFile = SharedFile(url: url)
                    default: throw NativeError("Unsupported native action.")
                    }
                    replyHandler(["ok": true], nil)
                } catch is NativeAuthenticationCancelled { replyHandler(["cancelled": true], nil) }
                catch {
                    let detail = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
                    #if DEBUG
                    if ProcessInfo.processInfo.arguments.contains("-UITestSignedRelayDiagnostics"), let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
                        var diagnostics: [String: Any] = ["error":detail]
                        if let portal = self.chatGPTPortal?.viewControllers.first as? PlannerChatGPTPortal, let value = try? await portal.browser.evaluateJavaScript("JSON.stringify({path:location.pathname,visibility:document.visibilityState,focus:document.hasFocus(),dialogs:[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(n=>n.innerText.slice(0,1500)),inputs:[...document.querySelectorAll('input:not([type=password])')].map(n=>({type:n.type,label:n.getAttribute('aria-label')})),menus:[...document.querySelectorAll('[role=menu],[role=menuitem]')].map(n=>({text:n.innerText,rect:n.getBoundingClientRect().toJSON(),opacity:getComputedStyle(n).opacity,visibility:getComputedStyle(n).visibility})),actions:[...document.querySelectorAll('button[aria-label=\"Chat actions\"]')].map(n=>n.outerHTML),buttons:[...document.querySelectorAll('button')].filter(n=>n.getClientRects().length).map(n=>({label:n.getAttribute('aria-label')||n.getAttribute('title')||n.innerText,disabled:n.disabled,testid:n.dataset.testid})),composer:document.querySelector('[contenteditable=true][role=textbox]')?.outerHTML})") as? String { diagnostics["page"] = value }
                        if let data = try? JSONSerialization.data(withJSONObject: diagnostics) { try? data.write(to: folder.appendingPathComponent("SignedRelayFailure.json"),options:.atomic) }
                    }
                    #endif
                    replyHandler(nil,detail)
                }
            }
        }
        private func destination(_ name: String) throws -> URL {
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Planner-" + UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let safe = URL(fileURLWithPath: name).lastPathComponent
            return folder.appendingPathComponent(safe.isEmpty ? "Planner download" : safe)
        }
        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { model.loading = true; model.error = nil; hideScreenTime() }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            model.loading = false; WidgetCenter.shared.reloadAllTimelines()
            #if targetEnvironment(macCatalyst)
            webView.window?.windowScene?.sizeRestrictions?.minimumSize = CGSize(width: 740, height: 500)
            webView.window?.windowScene?.title = "Flow"
            (webView as? MacPlannerWebView)?.configureMacWindowChrome()
            (webView as? MacPlannerWebView)?.syncMacWindowChrome(force: true)
            #endif
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self, weak webView] in
                guard let webView, !webView.isLoading else { return }
                self?.checkPage(webView)
            }
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
        private func failed(_ error: Error) {
            guard (error as NSError).code != NSURLErrorCancelled else { return }
            model.loading = false; model.error = "Check your connection and try again. Your saved Planner data stays in your account."
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { recover(webView) }
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
            if AppConfiguration.isPlanner(url) || url.scheme == "about" || url.scheme == "blob" {
                decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow); return
            }
            if ["https", "http"].contains(url.scheme ?? "") { model.browser = BrowserDestination(url: url) }
            else if ["mailto", "tel"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
        func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            let attachment = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment") == true
            decisionHandler(!navigationResponse.canShowMIMEType || attachment ? .download : .allow)
        }
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = navigationAction.request.url {
                if AppConfiguration.isPlanner(url) || url.scheme == "blob" { webView.load(navigationAction.request) }
                else if ["https", "http"].contains(url.scheme ?? "") { model.browser = BrowserDestination(url: url) }
            }
            return nil
        }
        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            do { let url = try destination(suggestedFilename); downloads[ObjectIdentifier(download)] = url; completionHandler(url) }
            catch { completionHandler(nil); model.error = "Could not save the download." }
        }
        func downloadDidFinish(_ download: WKDownload) {
            if let url = downloads.removeValue(forKey: ObjectIdentifier(download)) { model.sharedFile = SharedFile(url: url) }
        }
        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            downloads.removeValue(forKey: ObjectIdentifier(download)); model.error = "Download interrupted. Please try again."
        }
        private func present(_ alert: UIAlertController) {
            var controller = webView?.window?.rootViewController
            while let next = controller?.presentedViewController { controller = next }
            controller?.present(alert, animated: true)
        }
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let alert = UIAlertController(title: "AI Planner", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() }); present(alert)
        }
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let alert = UIAlertController(title: "AI Planner", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) }); present(alert)
        }
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == AppConfiguration.origin.host && frame.isMainFrame ? .prompt : .deny)
        }
    }
}


/// The real ChatGPT website, with its own persistent account-isolated WebKit store.
/// No Planner native bridge is injected here, and no credentials are read or exported.
@MainActor final class PlannerChatGPTPortal: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let account: String
    var onClose: (() -> Void)?
    var pendingDownloads: [ObjectIdentifier: URL] = [:]
    var downloadMimes: [ObjectIdentifier: String] = [:]
    var downloadResult: [String: Any]?
    var downloadFailure: String?
    private var responseDownloadPending = false
    private var responseDownloadGeneration: UUID?
    private var responseDownloadGenerations: [ObjectIdentifier: UUID] = [:]
    private var responseDownloadPopups: [WKWebView] = []
    private var blobDownloadBridge: PlannerRelayBlobBridge?
    var documentCommitted = false
    var webFailure: String?
    var recoveryCount = 0
    var preparedFileFingerprint: String?
    var loadedChat: String?
    var pendingURL: String?
    var isNavigatingForRelay=false
    var pendingChat: String?
    var submittedDraftFingerprint: String?
    var baseline = 0
    var baselineReplyKey = ""
    var baselineReplyText = ""
    var sawRunning = false
    var lastText = ""
    var changedAt = Date()
    var startedAt = Date()
    var browser: WKWebView!
    let status = UILabel()
    private var siteSignInMode = false
    private var siteSignInSurfaceActive = false
    private let siteSignInLoading = UIView()
    // BEGIN_SITE_SIGNIN_SURFACE
    static let siteSignInSurface = #"""
    (()=>{
      const permission=window.__plannerSignInState?.()||{};
      // Consent menus use portals outside the card. Never isolate/reflow the
      // provider page during permission choice or its follow-up confirmation.
      if(permission.approval||(window.__plannerNativeApprovalActive&&!permission.credentialRequired)){
        window.__plannerNativeApprovalActive=true;
        window.__plannerSiteSignIn?.restore();
        const visible=n=>n.getClientRects().length&&!n.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]');
        const popup=[...document.querySelectorAll('[role=menu],[role=alertdialog],[role=dialog]')].some(visible);
        const controls=[...document.querySelectorAll('button')].filter(n=>visible(n)&&!n.disabled&&/^(Allow|Allow once|Allow for all sites|Approve)$/i.test((n.getAttribute('aria-label')||n.textContent||'').trim()));
        let domain='';
        if(permission.approval){
          let card=controls.find(n=>n.closest('[role=dialog],[role=alertdialog]'))?.closest('[role=dialog],[role=alertdialog]')||controls[0]?.parentElement;
          for(let node=card,depth=0;node&&node!==document.body&&depth<6;node=node.parentElement,depth++){
            if(/https?:\/\//i.test(node.innerText)&&[...node.querySelectorAll('button')].some(n=>/^Deny$/i.test(n.textContent.trim()))){card=node;break}
          }
          domain=(card?.innerText||'').match(/https?:\/\/([a-z0-9.-]+)/i)?.[1]||'';
          // Do not move an open menu out from under the user's pointer.
          if(!popup)card?.scrollIntoView({block:'nearest',inline:'nearest'});
        }
        return {found:!!permission.approval||popup,domain,approval:true};
      }
      if(window.__plannerSiteSignIn)return window.__plannerSiteSignIn.refresh();
      const html=document.documentElement,attr='data-planner-secure-';
      const style=document.createElement('style');
      style.textContent=`
        html[data-planner-site-signin]{width:100%!important;max-width:100%!important;height:auto!important;min-height:100%!important;overflow-x:hidden!important;overflow-y:auto!important}
        html[data-planner-site-signin] body{display:block!important;position:static!important;width:100%!important;max-width:100%!important;height:auto!important;min-height:100%!important;margin:0!important;padding:16px!important;overflow:visible!important;box-sizing:border-box!important}
        html[data-planner-site-signin][data-planner-secure-waiting] body{visibility:hidden!important}
        html[data-planner-site-signin] [data-planner-secure-hidden]{display:none!important}
        html[data-planner-site-signin] [data-planner-secure-path]{display:block!important;position:static!important;inset:auto!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;width:100%!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;clip:auto!important;clip-path:none!important;contain:none!important;content-visibility:visible!important;visibility:visible!important;opacity:1!important;box-shadow:none!important;border:0!important;background:none!important;box-sizing:border-box!important}
        html[data-planner-site-signin] [data-planner-secure-root]{display:block!important;position:relative!important;inset:auto!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;width:100%!important;min-width:0!important;max-width:520px!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0 auto!important;overflow:visible!important;clip:auto!important;clip-path:none!important;visibility:visible!important;opacity:1!important;box-sizing:border-box!important;overflow-wrap:anywhere!important}
        html[data-planner-site-signin] [data-planner-secure-root]>div,
        html[data-planner-site-signin] [data-planner-secure-root] form{width:100%!important;min-width:0!important;max-width:100%!important;box-sizing:border-box!important}
        html[data-planner-site-signin] [data-planner-secure-fit]{position:relative!important;inset:auto!important;transform:none!important;translate:none!important;width:100%!important;min-width:0!important;max-width:100%!important;margin-inline:0!important;box-sizing:border-box!important}
        html[data-planner-site-signin] [data-planner-secure-actions]{flex-wrap:wrap!important;min-width:0!important;max-width:100%!important}
        html[data-planner-site-signin] [data-planner-secure-root] input:not([type=checkbox]):not([type=radio]):not([type=hidden]),
        html[data-planner-site-signin] [data-planner-secure-root] select{font-size:16px!important;width:100%!important;min-width:0!important;max-width:100%!important;box-sizing:border-box!important}
        html[data-planner-site-signin] [data-planner-secure-root] button{font-size:16px!important;white-space:normal!important;min-height:44px!important;min-width:0!important;max-width:100%!important;box-sizing:border-box!important;overflow-wrap:anywhere!important}
        html[data-planner-site-signin] [data-planner-secure-root] button span{white-space:normal!important;min-width:0!important;overflow:visible!important;text-overflow:clip!important}
        html[data-planner-site-signin] [data-planner-secure-root] h1,
        html[data-planner-site-signin] [data-planner-secure-root] h2,
        html[data-planner-site-signin] [data-planner-secure-root] h3{white-space:normal!important;overflow-wrap:anywhere!important}
        html[data-planner-site-signin] [data-planner-secure-root] iframe{max-width:100%!important;box-sizing:border-box!important}
      `;
      document.head.append(style);
      const marks=['hidden','path','root','fit','actions'];
      const clear=()=>{for(const name of marks)document.querySelectorAll('['+attr+name+']').forEach(n=>n.removeAttribute(attr+name))};
      const label=n=>(n.getAttribute('aria-label')||n.textContent||'').trim();
      const headings=n=>[...n.querySelectorAll('h1,h2,h3,h4,legend,p,strong,[role=heading]')].map(n=>n.textContent||'').join('\n');
      const approvalAction=/^(Allow|Allow once|Allow for all sites|Approve)$/i;
      const currentNode=n=>!!n?.isConnected&&!!n.getClientRects().length&&!n.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]')&&(window.__plannerSignInCurrent?.(n,(/^Open cloud browser$/i.test(label(n))||approvalAction.test(label(n)))||[...n.querySelectorAll('button,a[href]')].some(b=>/^Open cloud browser$/i.test(label(b))||approvalAction.test(label(b))))??true);
      const actions=/^(Open cloud browser|Take over|Take over to sign in|Sign in on web page|Return control|I.m done|Use saved account|Other sign-in options|Use passkey|Allow|Allow once|Allow for all sites|Approve)$/i;
      const authHint=/sign in|log in|saved account|verify your identity|verification|security code|passcode|two.step|multi.factor|duo|approve|browser access|visit site|access to|allow.*access/i;
      const isAuthForm=n=>!!n.querySelector('input[type=password],input[autocomplete=one-time-code]')||authHint.test(headings(n));
      const isAuthDialog=n=>authHint.test(headings(n))&&[...n.querySelectorAll('button')].some(b=>/^(Sign in|Log in|Allow|Approve|Continue|Next|Verify)$/i.test(label(b))||actions.test(label(b)));
      const domain=n=>{
        const shown=headings(n),match=shown.match(/sign in to\s+([a-z0-9.-]+\.[a-z]{2,})/i);
        if(match)return match[1].toLowerCase();
        const access=(n.innerText||shown).match(/allow[\s\S]*?access[\s\S]*?https?:\/\/([a-z0-9.-]+)/i);if(access)return access[1].toLowerCase();
        for(const p of n.querySelectorAll('p,span')){if(p.childElementCount)continue;const match=(p.textContent||'').trim().match(/^https?:\/\/([a-z0-9.-]+)(?:\/)?$/i);if(match)return match[1].toLowerCase()}
        return '';
      };
      let current=null,targetDomain='';
      let blockedComposer=null,composerWasInert=false;
      const blockComposer=()=>{const box=window.__plannerComposer?.()||document.querySelector('#prompt-textarea,[data-composer-markdown]');if(!box)return;if(blockedComposer!==box){if(blockedComposer)blockedComposer.inert=composerWasInert;blockedComposer=box;composerWasInert=box.inert}if(box.contains(document.activeElement))document.activeElement.blur();box.inert=true};
      const restoreComposer=()=>{if(blockedComposer)blockedComposer.inert=composerWasInert;blockedComposer=null};
      const fit=root=>{
        const field=[...root.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea')].find(n=>!n.disabled&&n.getClientRects().length);
        if(field&&!root.contains(document.activeElement))field.focus({preventScroll:true});
        const bounds=root.getBoundingClientRect();
        for(const node of root.querySelectorAll('div,section,form,[role=dialog],[role=alertdialog]')){
          const rect=node.getBoundingClientRect();
          if(node.querySelector('input,button,iframe')&&(rect.width>bounds.width+1||rect.left<bounds.left-1||rect.right>bounds.right+1))node.setAttribute(attr+'fit','');
          if(getComputedStyle(node).display==='flex'&&getComputedStyle(node).flexDirection==='row')node.setAttribute(attr+'actions','');
        }
        targetDomain=domain(root)||targetDomain;
        return {found:true,domain:targetDomain};
      };
      const consentRoot=()=>{
        for(const button of [...document.querySelectorAll('button')].filter(n=>currentNode(n)&&approvalAction.test(label(n)))){
          for(let parent=button.parentElement,depth=0;parent&&parent!==document.body&&depth<6;parent=parent.parentElement,depth++){
            if(/allow[\s\S]*?access|browser access|access to|visit site/i.test(parent.innerText)&&[...parent.querySelectorAll('button')].some(n=>/^Deny$/i.test(label(n))))return parent;
            if(parent.matches('main,article,[data-turn-key]'))break;
          }
        }
        return null;
      };
      const refresh=(rescan=false)=>{
        blockComposer();
        const consent=consentRoot();
        if(!consent&&[...document.querySelectorAll('video')].some(video=>video.srcObject?.getVideoTracks?.().some(track=>track.readyState==='live'))){clear();html.removeAttribute('data-planner-site-signin');html.removeAttribute('data-planner-secure-waiting');current=null;return {found:true,domain:targetDomain}}
        if(!consent&&!rescan&&currentNode(current)&&(isAuthForm(current)||isAuthDialog(current)||[...current.querySelectorAll('button,a[href]')].some(n=>actions.test(label(n)))))return fit(current);
        // Keep every original node, React ancestor, iframe and submit handler in place.
        // Disable our layout rules only for this synchronous discovery pass.
        html.removeAttribute('data-planner-site-signin');clear();
        let root=consent||[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].filter(n=>currentNode(n)&&isAuthDialog(n)).at(-1);
        if(!root){
          const form=[...document.querySelectorAll('form')].filter(n=>currentNode(n)&&isAuthForm(n)).at(-1);
          if(form){
            root=form;
            for(let parent=form.parentElement,depth=0;parent&&parent!==document.body&&depth<4;parent=parent.parentElement,depth++){
              if(parent.matches('main,article,[data-turn-key]')||parent.querySelector('#prompt-textarea,[data-composer-markdown]'))break;
              if(parent.querySelectorAll('form').length<=1&&authHint.test(headings(parent))){root=parent;break}
            }
          }
        }
        if(!root){
          const button=[...document.querySelectorAll('button,a[href]')].filter(n=>currentNode(n)&&actions.test(label(n))).at(-1);
          if(button){
            if(/^Open cloud browser$/i.test(label(button)))root=button;
            for(let parent=root?null:button.parentElement,depth=0;parent&&parent!==document.body&&depth<5;parent=parent.parentElement,depth++){
              if(parent.matches('main,article,[data-turn-key]')||parent.querySelector('#prompt-textarea,[data-composer-markdown]'))break;
              if(authHint.test(headings(parent))||parent.querySelector('input:not([type=hidden]),iframe')){root=parent;break}
            }
            root ||= button.parentElement;
          }
        }
        html.setAttribute('data-planner-site-signin','');
        if(!root||root===document.body){current=null;html.removeAttribute('data-planner-site-signin');html.removeAttribute('data-planner-secure-waiting');const active=document.activeElement;if(active?.matches('input,textarea,[contenteditable=true]'))active.blur();return {found:false,domain:targetDomain}}
        root.setAttribute(attr+'root','');let child=root;
        for(let parent=root.parentElement;parent;child=parent,parent=parent.parentElement){
          for(const sibling of parent.children)if(sibling!==child&&!['SCRIPT','STYLE','LINK'].includes(sibling.tagName))sibling.setAttribute(attr+'hidden','');
          if(parent===document.body)break;
          parent.setAttribute(attr+'path','');
        }
        current=root;html.removeAttribute('data-planner-secure-waiting');
        return fit(root);
      };
      const observer=new MutationObserver(records=>{
        const outside=records.some(record=>record.type==='attributes'||[...record.addedNodes].some(node=>node instanceof Element&&!current?.contains(node)&&(node.matches('form,[role=dialog],[role=alertdialog],input,button,iframe,h1,h2,h3')||node.querySelector('form,[role=dialog],[role=alertdialog],input,button,iframe,h1,h2,h3'))));
        refresh(outside);
      });
      observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','data-state','data-talvt-turn-state']});
      window.__plannerSiteSignIn={refresh,restore:()=>{observer.disconnect();clear();restoreComposer();style.remove();html.removeAttribute('data-planner-site-signin');html.removeAttribute('data-planner-secure-waiting');delete window.__plannerSiteSignIn}};
      return refresh();
    })()
    """#
    // END_SITE_SIGNIN_SURFACE
    // BEGIN_SITE_SIGNIN_HANDOFF
    static let siteSignInHandoff = #"""
    (()=>{
      // Browser consent must stay visible until the user chooses an option.
      // A cloud-browser handoff elsewhere in this turn must not dismiss it.
      if(window.__plannerSignInState?.().approval)return {kind:'approval'};
      const label=n=>(n.getAttribute('aria-label')||n.innerText||n.textContent||'').trim();
      const latest=[...document.querySelectorAll('[data-message-author-role=assistant],article,[data-turn-key]')].at(-1)?.innerText||'';
      const pendingDuo=/duo/i.test(latest)&&/pending|timed out|try again|approve.*push/i.test(latest);
      const current=n=>(window.__plannerSignInCurrent?.(n,true)??true)||(pendingDuo&&n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden=true]'));
      const buttons=[...document.querySelectorAll('button,a[href]')].filter(current);
      if(!window.__plannerSavedSignInObserver){
        window.__plannerSavedSignInObserver=true;
        document.addEventListener('click',event=>{const button=event.target.closest?.('button');if(button&&/^(Use saved account|Use saved details|Sign in|Continue)$/i.test(label(button))&&button.closest('form,[role=dialog],[role=alertdialog]'))window.__plannerSavedSignInAt=Date.now()},true);
      }
      const privateForm=[...document.querySelectorAll('input')].some(n=>current(n)&&(window.__plannerCredentialInput?.(n)||n.matches('input[type=password],input[autocomplete=one-time-code]')))||buttons.some(n=>/^(Use saved account|Use saved details)$/i.test(label(n)));
      if(privateForm){return {kind:'form'}}
      if(window.__plannerSavedSignInAt&&Date.now()-window.__plannerSavedSignInAt>2000&&!privateForm){
        buttons.find(n=>/^Return control$/i.test(label(n)))?.click();
        window.__plannerSiteSignIn?.restore();delete window.__plannerSavedSignInAt;
        return {kind:'returned'};
      }
      // Closing the original browser pane is an explicit return to chat, not
      // proof of successful authentication. Do not reopen its old transcript link.
      if(window.__plannerWebsiteBrowserVisible&&!document.querySelector('video')){
        const credential=[...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].some(n=>window.__plannerSignInCurrent?.(n)??true);
        if(credential){delete window.__plannerWebsiteBrowserVisible;delete window.__plannerWebsiteBrowserGoneAt;delete window.__plannerWebsiteHandoffOpened;return {kind:'form'}}
        if(!credential){
          window.__plannerWebsiteBrowserGoneAt ||= Date.now();
          if(Date.now()-window.__plannerWebsiteBrowserGoneAt>=1500)return {kind:'returned'};
          return {kind:'opening'};
        }
      }else{delete window.__plannerWebsiteBrowserGoneAt}
      const retry=buttons.find(n=>/^Click to connect$/i.test(label(n)));
      if(retry&&!retry.disabled){
        const count=window.__plannerWebsiteRetries||0;
        if(count>=3)return {kind:'browser',ready:false,failed:true};
        if(Date.now()-(window.__plannerWebsiteRetryAt||0)>5000){
          window.__plannerWebsiteRetries=count+1;window.__plannerWebsiteRetryAt=Date.now();
          window.__plannerWebsiteControlRequested=false;retry.click();
        }
        return {kind:'opening'};
      }
      const videos=[...document.querySelectorAll('video')].filter(v=>v.srcObject?.getVideoTracks?.().some(t=>t.readyState==='live'));
      if(videos.length){
        window.__plannerWebsiteBrowserVisible=true;
        window.__plannerSiteSignIn?.restore();
        const ready=!document.body.innerText.includes('Connecting to ChatGPT')&&videos.some(v=>v.readyState>=2&&v.videoWidth>0);
        const controlling=buttons.some(n=>/^Return control$/i.test(label(n)));
        if(ready&&!controlling&&!window.__plannerWebsiteControlRequested){
          const takeover=buttons.find(n=>/^(Take over|Take over to sign in)$/i.test(label(n)));
          if(takeover){window.__plannerWebsiteControlRequested=true;takeover.click()}
        }
        return {kind:'browser',ready,controlling};
      }
      const entry=buttons.filter(n=>/^(Open cloud browser|Take over to sign in|Take over)$/i.test(label(n))&&current(n)).at(-1);
      if(entry){
        if(!window.__plannerWebsiteHandoffOpened){
          window.__plannerWebsiteHandoffOpened=true;window.__plannerWebsiteControlRequested=false;
          window.__plannerSiteSignIn?.restore();entry.click();
        }
        return {kind:'opening'};
      }
      if(window.__plannerWebsiteHandoffOpened)return {kind:'opening'};
      const credential=[...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].some(n=>window.__plannerSignInCurrent?.(n)??true);
      if(!credential){buttons.find(n=>/^Scroll to bottom$/i.test(label(n)))?.click();window.__plannerScrollLatest?.()}
      return {kind:'form'};
    })()
    """#
    // END_SITE_SIGNIN_HANDOFF

    func beginSiteSignIn() {
        siteSignInMode = true;siteSignInSurfaceActive=false;returnAfterWebsiteInteraction=true;observedWebsiteInteraction=false
        browser.alpha=1;browser.accessibilityIdentifier="websiteSignInWebView";title="Connect website"
        navigationItem.leftBarButtonItem=UIBarButtonItem(title:"Cancel",style:.plain,target:self,action:#selector(close))
        navigationItem.rightBarButtonItems=[UIBarButtonItem(title:"Done",style:.done,target:self,action:#selector(finishSiteSignIn))]
        status.text="Opening website sign-in…";siteSignInLoading.isHidden=false
        Task { @MainActor [weak self] in await self?.refreshSiteSignIn() }
    }
    @objc private func finishSiteSignIn() {
        guard siteSignInMode else{return}
        Task { @MainActor [weak self] in
            guard let self else{return}
            // Give the original provider browser back to the assistant before
            // returning to the existing Planner conversation. Never reload it.
            _ = try? await self.browser.evaluateJavaScript(#"""
            (()=>{const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();const button=[...document.querySelectorAll('button')].filter(n=>n.getClientRects().length&&/^(Return control|I.m done)$/i.test(label(n))).at(-1);button?.click()})()
            """#)
            self.onClose?()
        }
    }
    // BEGIN_GMAIL_CONNECTED_ACCOUNTS
    static let gmailConnectedAccountsScript = #"""
    (()=>{
      if(location.hostname!=='chatgpt.com'||location.pathname!=='/settings/plugins-settings/plugin_connector_1p_95d39881713c8191931482a62d6edff9')return null;
      const heading=[...document.querySelectorAll('h1,h2,h3,div,span')].find(n=>n.childElementCount===0&&n.textContent.trim()==='Connected accounts');
      if(!heading)return null;
      let section=heading;
      for(let depth=0;section&&depth<7;depth++,section=section.parentElement){
        const text=section.innerText||'';
        if(/Connect another account/.test(text))return [...new Set((text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[]).map(email=>email.toLowerCase()))].slice(0,10);
      }
      return null;
    })()
    """#
    // END_GMAIL_CONNECTED_ACCOUNTS
    private var gmailInitialAccounts: Set<String>?
    var gmailObservedAccounts: [String] = []
    private var gmailStableChanges = 0
    private func gmailAccountsChanged() async -> Bool {
        guard gmailAccountManagement, documentCommitted, let emails = try? await browser.evaluateJavaScript(Self.gmailConnectedAccountsScript) as? [String] else { return false }
        gmailObservedAccounts = emails
        let current = Set(emails)
        guard let initial = gmailInitialAccounts else { gmailInitialAccounts=current; return false }
        if !current.subtracting(initial).isEmpty { gmailStableChanges += 1 } else { gmailStableChanges=0 }
        return gmailStableChanges >= 2
    }
    var gmailAccountManagement = false
    func openGmailAccounts() throws {
        guard pendingChat == nil else { throw NativeError("Stop or finish the current ChatGPT reply before managing Gmail accounts.") }
        endSiteSignIn()
        returnAfterAuthentication = false; returnAfterWebsiteInteraction = false
        gmailInitialAccounts=nil; gmailObservedAccounts=[]; gmailStableChanges=0
        gmailAccountManagement = true; documentCommitted = false
        browser.load(URLRequest(url:URL(string:"https://chatgpt.com/settings/plugins-settings/plugin_connector_1p_95d39881713c8191931482a62d6edff9")!,cachePolicy:.reloadIgnoringLocalCacheData))
    }
    func endSiteSignIn() {
        guard siteSignInMode else{return};siteSignInMode=false;siteSignInSurfaceActive=false;siteSignInLoading.isHidden=true;returnAfterWebsiteInteraction=false;observedWebsiteInteraction=false
        browser.evaluateJavaScript("window.__plannerSiteSignIn?.restore();delete window.__plannerWebsiteHandoffOpened;delete window.__plannerWebsiteControlRequested;delete window.__plannerWebsiteRetries;delete window.__plannerWebsiteRetryAt;delete window.__plannerWebsiteBrowserVisible;delete window.__plannerWebsiteBrowserGoneAt;delete window.__plannerNativeApprovalActive",completionHandler:{_,_ in})
        browser.alpha=1;browser.accessibilityIdentifier="chatGPTPortalWebView";title="ChatGPT website"
        configureBrowserNavigation()
    }
    private func refreshSiteSignIn() async {
        guard siteSignInMode else{return}
        if browser.url?.scheme == "https",let host=browser.url?.host,host != "chatgpt.com" {
            observedWebsiteInteraction=true;siteSignInSurfaceActive=true;browser.alpha=1;siteSignInLoading.isHidden=true;status.text="Sign in to "+host;return
        }
        guard documentCommitted else{status.text="Opening website sign-in…";return}
        do {
            // Open the provider's handoff before applying any focused-form CSS.
            // Its virtualized conversation and WebRTC player keep their original layout.
            let handoff=try await browser.evaluateJavaScript(Self.siteSignInHandoff) as? [String:Any] ?? [:]
            guard siteSignInMode else{return}
            if handoff["kind"] as? String == "returned" { onClose?();return }
            if ["browser","opening"].contains(handoff["kind"] as? String ?? "") {
                siteSignInSurfaceActive=true;observedWebsiteInteraction=true
                let ready=handoff["ready"] as? Bool == true
                let failed=handoff["failed"] as? Bool == true
                siteSignInLoading.isHidden=ready || failed
                status.text=failed ? "The website connection paused. Tap to reconnect." : ready ? (handoff["controlling"] as? Bool == true ? "You have control. Complete sign-in below." : "Complete the website sign-in below.") : "Connecting to the website…"
                return
            }
            let surface=try await browser.evaluateJavaScript(Self.siteSignInSurface) as? [String:Any] ?? [:]
            guard siteSignInMode else{return}
            siteSignInSurfaceActive=surface["found"] as? Bool == true
            siteSignInLoading.isHidden=siteSignInSurfaceActive || observedWebsiteInteraction
            if siteSignInSurfaceActive {observedWebsiteInteraction=true}
            let host=surface["domain"] as? String ?? ""
            status.text=siteSignInSurfaceActive ? (host.contains("duosecurity.com") ? "Enter the SMS code, then tap Sign in. No code? Tap Not now, then Done to return to Flow. Done/Cancel alone do not resend a code." : (host.isEmpty ? "Your chat continues after sign-in." : "Sign in to "+host)) : "Waiting for the website…"
        } catch {status.text="The sign-in form is loading…"}
    }
    init(account: String) { self.account = account; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError("init(coder:) is unavailable") }
    private var mcpAuthorizationPopup:PlannerWebsiteSignInPopup?
    var mcpSetupMode=false
    var mcpSetupStage=""
    func endMCPSetup(){
        guard mcpSetupMode else{return};mcpSetupMode=false;mcpSetupStage=""
        if let popup=mcpAuthorizationPopup {popup.browser.stopLoading();popup.willMove(toParent:nil);popup.view.removeFromSuperview();popup.removeFromParent();mcpAuthorizationPopup=nil}
        browser.evaluateJavaScript("window.__plannerMCPSurface?.stop()",completionHandler:nil)
    }
    func openMCPSetup() async throws -> [String:Any] {
        endSiteSignIn()
        _ = try? await browser.evaluateJavaScript("window.__plannerLiveSurface?.stop();window.__plannerMCPSurface?.stop()")
        documentCommitted=false
        browser.load(URLRequest(url:URL(string:"https://chatgpt.com/settings/plugins-settings")!,cachePolicy:.reloadIgnoringLocalCacheData))
        for _ in 0..<200 {if documentCommitted && !browser.isLoading {break};try await Task.sleep(for:.milliseconds(100))}
        guard mcpSetupMode,liveEmbedded else{throw NativeError("MCP setup was closed.")}
        do {
            let result=try await browser.evaluateJavaScript(Self.mcpSetupScript) as? [String:Any] ?? [:]
            guard mcpSetupMode,liveEmbedded else{throw NativeError("MCP setup was closed.")}
            mcpSetupStage=result["stage"] as? String ?? "";browser.alpha=1;return result
        }catch{browser.alpha=0;mcpSetupMode=false;throw error}
    }
    private static let mcpSetupScript = #"""
(async()=>{
 const visible=n=>!!n&&n.getBoundingClientRect().width>0&&n.getAttribute('aria-hidden')!=='true';
 const label=n=>(n.getAttribute('aria-label')||n.innerText||n.textContent||'').trim().replace(/\s+/g,' ');
 const buttons=()=>[...document.querySelectorAll('button,a,[role=tab],[role=menuitem]')].filter(visible);
 const find=re=>buttons().find(n=>re.test(label(n)));
 const pause=()=>new Promise(r=>setTimeout(r,150));
 let cancelled=false;const clicked=new Set();
 const click=(key,n)=>{if(!n||clicked.has(key))return false;clicked.add(key);n.click();return true};
 function crop(){
  let style=document.getElementById('planner-mcp-surface');
  if(!style){style=document.createElement('style');style.id='planner-mcp-surface';style.textContent=`html,body{width:100%!important;min-width:0!important;overflow:auto!important} [data-planner-mcp-root]{position:fixed!important;inset:0!important;transform:none!important;width:100%!important;min-width:0!important;max-width:100%!important;max-height:100%!important;height:100%!important;border-radius:0!important} [role=dialog] input{max-width:100%!important} [role=dialog] [class*=min-w-]{min-width:0!important} [data-planner-mcp-hidden]{visibility:hidden!important;pointer-events:none!important}`;document.head.append(style)}
  const dialogs=[...document.querySelectorAll('[role=dialog]')].filter(visible);
  const root=dialogs.at(-1)||document.querySelector('main');if(root)root.setAttribute('data-planner-mcp-root','');
  if(root){let n=root;while(n&&n!==document.body){for(const sibling of n.parentElement?.children||[])if(sibling!==n&&!sibling.querySelector('[role=dialog],[role=menu],[role=listbox]'))sibling.setAttribute('data-planner-mcp-hidden','');n=n.parentElement}}
 }
 function finish(stage){crop();window.__plannerMCPSetupReady=stage;return {stage}}
 window.__plannerMCPSurface={stop(){cancelled=true;document.getElementById('planner-mcp-surface')?.remove();document.querySelectorAll('[data-planner-mcp-hidden],[data-planner-mcp-root]').forEach(n=>{n.removeAttribute('data-planner-mcp-hidden');n.removeAttribute('data-planner-mcp-root')});delete window.__plannerMCPSetupReady}};
 for(let i=0;i<160;i++){
  if(cancelled)throw Error('MCP setup was closed.');
  if(location.hostname!=='chatgpt.com')return finish('authorization');
  const inputs=[...document.querySelectorAll('input')].filter(visible);
  const url=inputs.find(n=>(n.type==='url'&&/add custom mcp server/i.test(document.querySelector('[role=dialog]')?.innerText||''))||/mcp.*(?:server|url)|(?:server|mcp).*url/i.test((n.getAttribute('aria-label')||'')+' '+(n.placeholder||'')+' '+(n.labels?.[0]?.innerText||'')+' '+n.name));
  if(url){
   const fill=(n,value)=>{if(n&&!n.value){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}))}};
   fill(url,'https://flowgetapp.vercel.app/api/mcp');fill(inputs.find(n=>/^name$/i.test((n.getAttribute('aria-label')||n.labels?.[0]?.innerText||n.placeholder||'').trim())),'Flow');
   return finish('create');
  }
  const flowLink=buttons().find(n=>n.tagName==='A'&&[...n.querySelectorAll('div,span,strong')].some(part=>!part.childElementCount&&part.textContent.trim()==='Flow')&&(n.getAttribute('href')||'').startsWith('/settings/plugins-settings/'));
  if(click('installed-flow',flowLink)){await pause();continue}
  if([...document.querySelectorAll('h1,h2,h3')].some(n=>label(n)==='Flow')&&find(/^(?:connect|disconnect)$/i))return finish('connect');
  if(click('directory',find(/^browse directory$/i))){await pause();continue}
  if(click('custom-mcp',find(/^add custom mcp server$/i))){await pause();continue}
  if(!document.querySelector('[role=dialog]')&&click('add',find(/^add$/i))){await pause();continue}
  if(click('create',find(/^(?:create(?: (?:a )?(?:new |custom )?(?:app|connector|plugin))?|add (?:custom )?(?:app|connector|mcp server))$/i))){await pause();continue}
  const developer=find(/^developer mode(?:\s|$)/i);
  if(developer)return finish('developer'); // The user chooses whether to enable this account setting.
  if(click('advanced',find(/^advanced settings$/i))){await pause();continue}
  const dialog=[...document.querySelectorAll('[role=dialog]')].filter(visible).at(-1);
  if(dialog&&click('apps',find(/^(?:apps|connectors|plugins)(?: & connectors)?$/i))){await pause();continue}
  if(click('settings',find(/^settings$/i))){await pause();continue}
  if(!dialog&&click('profile',find(/^(?:open )?(?:profile|user|account)(?: menu)?$/i))){await pause();continue}
  if(inputs.some(n=>n.type==='password')||find(/^(?:log in|sign in)$/i))return finish('signin');
  await pause();
 }
 throw Error('ChatGPT’s Add custom MCP server form was not found. Open Plugins → Add → Add custom MCP server, or check whether this ChatGPT account permits custom MCP servers.');
})()
"""#
    var liveEmbedded=false
    private var liveRenderGeneration=0
    private func renderLiveSurface() {
        if mcpSetupMode {if !mcpSetupStage.isEmpty {browser.alpha=1};return}
        liveRenderGeneration += 1;let generation=liveRenderGeneration
        browser.evaluateJavaScript(Self.liveChatScript,completionHandler:nil)
        Task { @MainActor [weak self] in
            for _ in 0..<150 {
                guard let self,self.liveEmbedded,self.liveRenderGeneration==generation else{return}
                if (try? await self.browser.evaluateJavaScript("document.documentElement.dataset.plannerLiveChat==='true'")) as? Bool == true {self.browser.alpha=1;return}
                try? await Task.sleep(for:.milliseconds(100))
            }
        }
    }
    var onLiveConnect:(()->Void)?
    private var browserTopConstraint:NSLayoutConstraint?
    private var liveTopConstraint:NSLayoutConstraint?
    private static let liveChatScript = #"""
(()=>{
 if(window.__plannerLiveSurface)return window.__plannerLiveSurface.start();
 let enabled=false,observer,frame=0;
 const visible=n=>n&&n.getClientRects().length;
 const composer=()=>window.__plannerComposer?.();
 const style=document.createElement('style');style.id='planner-live-chat-style';
 style.textContent=`html[data-planner-live-chat] [data-planner-live-flow-plus]{color:#93b4ff!important;background:#252e40!important;border-radius:50%!important}html[data-planner-live-chat] body{margin:0!important;overflow:hidden!important}html[data-planner-live-chat] [data-planner-live-hidden]{display:none!important}html[data-planner-live-chat] [data-planner-live-path]{display:contents!important}html[data-planner-live-chat] [data-planner-live-root]{position:fixed!important;inset:0!important;width:100%!important;max-width:none!important;min-width:0!important;height:100%!important;margin:0!important;transform:none!important;flex:1!important}html[data-planner-live-chat] [data-planner-live-user]{font-size:0!important;line-height:0!important}html[data-planner-live-chat] [data-planner-live-user] *{font-size:0!important;line-height:0!important}html[data-planner-live-chat] [data-planner-live-user]::after{content:attr(data-planner-live-user);font-size:16px;line-height:1.5;white-space:pre-wrap}html[data-planner-live-chat] [data-planner-live-internal]{height:0!important;min-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important}`;
 const rawText=n=>n.textContent||'';
 const mark=(n,name,value='')=>{if(n.getAttribute(name)!==value)n.setAttribute(name,value)};
 function apply(){
  frame=0;if(!enabled)return;
  if(!style.isConnected)document.head.append(style);
  const box=composer();if(!box)return;
  const root=box.closest('main')||[...document.querySelectorAll('main')].find(visible);if(!root)return;
  root.querySelectorAll(':scope > header,:scope > [role=banner]').forEach(n=>mark(n,'data-planner-live-hidden'));
  mark(document.documentElement,'data-planner-live-chat','true');mark(root,'data-planner-live-root');
  const plus=[...root.querySelectorAll('button')].find(n=>n.hasAttribute('data-planner-live-flow-plus')||/^(Add files and more|Attach files|Add photos & files|Add content)$/i.test(n.getAttribute('aria-label')||'')||n.dataset.testid==='composer-plus-btn'||n.querySelector('use[href*="codex-icon-plus"]'));
  if(plus){if(!plus.hasAttribute('data-planner-live-flow-plus'))plus.setAttribute('data-planner-live-flow-plus',JSON.stringify({label:plus.getAttribute('aria-label'),title:plus.getAttribute('title')}));mark(plus,'aria-label','Connect sites with Flow');mark(plus,'title','Connect sites with Flow');}

  let node=root;
  while(node.parentElement&&node.parentElement!==document.documentElement){
   for(const sibling of node.parentElement.children){
    if(sibling===node||sibling===style||sibling.tagName==='SCRIPT'||sibling.tagName==='STYLE')continue;
    if(sibling.matches('[role=dialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]')||sibling.querySelector('[role=dialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]')){sibling.removeAttribute('data-planner-live-hidden');continue;}
    mark(sibling,'data-planner-live-hidden');
   }
   node=node.parentElement;if(node!==document.body)mark(node,'data-planner-live-path');
  }
  for(const n of document.querySelectorAll('[data-message-author-role="user"],[data-markdown-text-tone="user-message"]')){
   const text=rawText(n);if(text.includes('Set up this dedicated Flow planner conversation.')){const row=n.closest('[data-turn-key],article,li');if(row)mark(row,'data-planner-live-internal');mark(n,'data-planner-live-internal');continue;}if(!text.includes('[Planner relay receipt:')){n.removeAttribute('data-planner-live-user');n.removeAttribute('data-planner-live-internal');continue;}
   const marker='Current user request:',start=text.lastIndexOf(marker);
   const prompt=start>=0?text.slice(start+marker.length).split(/\n\s*(?:File delivery \(only when returning requested files\):|Planner relay response ID:)/)[0].trim():'';
   if(prompt&&!/^Planner tool results|^Your last app-tool batch/.test(prompt))mark(n,'data-planner-live-user',prompt);
   else mark(n,'data-planner-live-internal');
  }
  for(const n of document.querySelectorAll('[data-message-author-role="assistant"],[data-markdown-text-style="assistant-message"]')){
   const previous=[...document.querySelectorAll('[data-message-author-role="user"],[data-markdown-text-tone="user-message"]')].filter(user=>user.compareDocumentPosition(n)&Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
   const setup=previous&&rawText(previous).includes('Set up this dedicated Flow planner conversation.');
   if(setup||rawText(n).includes('PLANNER_TOOL_REQUEST'))mark(n,'data-planner-live-internal');else n.removeAttribute('data-planner-live-internal');
  }
 }
 const schedule=()=>{if(enabled&&!frame)frame=requestAnimationFrame(apply)};
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('button');if(!button||button.disabled)return;
  if(enabled&&event.isTrusted&&button.hasAttribute('data-planner-live-flow-plus')){event.preventDefault();event.stopImmediatePropagation();void window.webkit.messageHandlers.plannerLiveChat.postMessage({action:'connections'});return;}

 },true);
 window.__plannerLiveSurface={start(){enabled=true;window.__plannerCodexCloud=location.pathname.startsWith('/local/');if(!observer){observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===Node.ELEMENT_NODE)))schedule()});observer.observe(document.documentElement,{childList:true,subtree:true})}schedule();return true},stop(){enabled=false;observer?.disconnect();observer=null;if(frame)cancelAnimationFrame(frame);frame=0;delete document.documentElement.dataset.plannerLiveChat;document.querySelectorAll('[data-planner-live-flow-plus]').forEach(n=>{try{const original=JSON.parse(n.getAttribute('data-planner-live-flow-plus'));for(const [key,value] of Object.entries({'aria-label':original.label,title:original.title})){if(value===null)n.removeAttribute(key);else n.setAttribute(key,value)}}catch{}n.removeAttribute('data-planner-live-flow-plus')});document.querySelectorAll('[data-planner-live-hidden],[data-planner-live-path],[data-planner-live-root],[data-planner-live-user],[data-planner-live-internal]').forEach(n=>{for(const name of [...n.attributes].map(a=>a.name).filter(n=>n.startsWith('data-planner-live-')))n.removeAttribute(name)});return true}};
 return window.__plannerLiveSurface.start();
})()
"""#
    func setLiveEmbedded(_ enabled:Bool) {
        guard liveEmbedded != enabled else{return}
        let wasLive=liveEmbedded;liveEmbedded=enabled
        browser.scrollView.bounces = !enabled
        browser.scrollView.alwaysBounceVertical=false
        browser.scrollView.alwaysBounceHorizontal=false
        if enabled && !wasLive {browser.alpha=0}
        status.isHidden=enabled
        if enabled {
            browserTopConstraint?.isActive=false
            if liveTopConstraint == nil {liveTopConstraint=browser.topAnchor.constraint(equalTo:view.topAnchor)}
            liveTopConstraint?.isActive=true
            navigationController?.setNavigationBarHidden(true,animated:false)
            renderLiveSurface()
        } else {
            liveRenderGeneration += 1;browser.alpha=1
            liveTopConstraint?.isActive=false;browserTopConstraint?.isActive=true
            browser.evaluateJavaScript("window.__plannerLiveSurface?.stop();window.__plannerMCPSurface?.stop()",completionHandler:nil)
        }
        setInteractive(enabled)
    }
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "ChatGPT website"
        view.backgroundColor = .systemBackground
        let configuration = WKWebViewConfiguration()
        let key = "chatgpt-web-store:" + account
        let identifier = UUID(uuidString: UserDefaults.standard.string(forKey: key) ?? "") ?? UUID()
        UserDefaults.standard.set(identifier.uuidString, forKey: key)
        configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: identifier)
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestGuestRelay") { configuration.websiteDataStore = .nonPersistent() }
        #endif
        configuration.userContentController.addUserScript(WKUserScript(source: Self.relayKeyboardScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        configuration.userContentController.addUserScript(WKUserScript(source: Self.composerReader, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        configuration.userContentController.addUserScript(WKUserScript(source: Self.deletionObserver, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let blobBridge=PlannerRelayBlobBridge(owner:self);blobDownloadBridge=blobBridge
        configuration.userContentController.addScriptMessageHandler(blobBridge,contentWorld:.page,name:"plannerResponseFile")
        configuration.userContentController.addScriptMessageHandler(blobBridge,contentWorld:.page,name:"plannerLiveChat")
        configuration.userContentController.addUserScript(WKUserScript(source:Self.blobDownloadCapture,injectionTime:.atDocumentStart,forMainFrameOnly:false))
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        browser = WKWebView(frame: .zero, configuration: configuration)
        browser.accessibilityIdentifier = "chatGPTPortalWebView"
        browser.navigationDelegate = self; browser.uiDelegate = self
        browser.allowsBackForwardNavigationGestures = true
        browser.translatesAutoresizingMaskIntoConstraints = false
        status.accessibilityIdentifier = "chatgpt-load-status"
        status.font = .preferredFont(forTextStyle: .caption1); status.numberOfLines = 0
        status.text = "Sign in or approve access here, then return to Planner. Credentials stay in ChatGPT’s secure sign-in flow."
        status.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(status); view.addSubview(browser)
        browserTopConstraint=browser.topAnchor.constraint(equalTo:status.bottomAnchor,constant:6)
        NSLayoutConstraint.activate([
            status.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 6),
            status.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 12),status.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),
            browserTopConstraint!,browser.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: view.trailingAnchor),browser.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        siteSignInLoading.backgroundColor = .systemBackground
        siteSignInLoading.accessibilityIdentifier = "websiteSignInLoading"
        siteSignInLoading.translatesAutoresizingMaskIntoConstraints=false;siteSignInLoading.isHidden=true;view.addSubview(siteSignInLoading)
        let spinner=UIActivityIndicatorView(style:.medium);spinner.translatesAutoresizingMaskIntoConstraints=false;spinner.startAnimating();siteSignInLoading.addSubview(spinner)
        NSLayoutConstraint.activate([siteSignInLoading.topAnchor.constraint(equalTo:browser.topAnchor),siteSignInLoading.leadingAnchor.constraint(equalTo:browser.leadingAnchor),siteSignInLoading.trailingAnchor.constraint(equalTo:browser.trailingAnchor),siteSignInLoading.bottomAnchor.constraint(equalTo:browser.bottomAnchor),spinner.centerXAnchor.constraint(equalTo:siteSignInLoading.centerXAnchor),spinner.centerYAnchor.constraint(equalTo:siteSignInLoading.centerYAnchor)])
        configureBrowserNavigation()
        loadHome()
    }
    private func loadHome() {
        documentCommitted = false; webFailure = nil
        status.text = "Loading ChatGPT… Sign in here, then tap Planner to return."
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestWebsiteSignInSurface") {
            browser.loadHTMLString(#"""
            <meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px -apple-system;margin:0}#host{position:fixed;left:50%;top:65%;transform:translate(-50%,-50%);width:640px}#card{width:512px;padding:24px;border:1px solid #ddd;border-radius:16px;background:white}input,button{font:inherit;padding:12px;border:1px solid #aaa;border-radius:8px}label{display:block;margin:12px 0}button{cursor:pointer}</style>
            <header>ChatGPT conversation fixture</header><article>Private conversation must stay hidden</article><div id="host"><section id="card"><p>https://login.microsoftonline.com</p><h2>Sign in to login.microsoftonline.com</h2><form onsubmit="event.preventDefault();if(document.getElementById('password').value!=='fixture-only'){document.getElementById('error').textContent='Try the fixture password';return}document.getElementById('card').innerHTML='<p>Preparing the next sign-in step</p>';setTimeout(()=>{document.getElementById('card').innerHTML='<form><h2>Verify your identity</h2><button type=button>Send fixture push</button><p>No MFA method selected</p></form>'},4500)"><label>Account<input aria-label="Fixture account" value="fixture@example.invalid" readonly></label><label>Password<input id="password" aria-label="Fixture password" type="password" autocomplete="off"></label><p id="error" role="alert"></p><div style="display:flex;justify-content:flex-end;gap:12px"><button type="button" onclick="window.open('about:blank','fixture-auth')?.document.write('<h1>SSO fixture popup</h1>')">Other sign-in options</button><button type="submit">Sign in</button></div></form></section></div><footer>Message ChatGPT<textarea aria-label="Fixture conversation composer"></textarea></footer>
            """#,baseURL:URL(string:"https://chatgpt.com/c/signin-fixture"));return
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestWebsitePopup") {
            browser.loadHTMLString(#"""
            <meta name="viewport" content="width=device-width,initial-scale=1"><h1>Original conversation QA</h1><p id="result">Thread stays open</p><button onclick="const p=window.open('about:blank','login');p.document.write(`<meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:16px system-ui;padding:16px}label{display:block;margin-bottom:16px}input,button{display:block;box-sizing:border-box;font:inherit;width:100%;min-height:44px}</style><h1>Microsoft sign-in fixture</h1><label>Email<input id='email' aria-label='Fixture email'></label><label>Password<input id='password' type='password' aria-label='Fixture password'></label><button onclick='if(document.getElementById(&quot;email&quot;).value!==&quot;fixture@example.invalid&quot;||document.getElementById(&quot;password&quot;).value!==&quot;fixture-only&quot;){document.getElementById(&quot;error&quot;).textContent=&quot;Fixture input failed&quot;;return}opener.document.getElementById(&quot;result&quot;).textContent=&quot;Signed in; original thread remains&quot;;window.close()'>Continue fixture sign-in</button><p id='error'></p>`)">Open sign-in fixture</button>
            """#, baseURL: URL(string: "http://127.0.0.1:5174")); return
        }
        #endif
        #if DEBUG
        if let value=ProcessInfo.processInfo.environment["PLANNER_TEST_CHAT_URL"], let target=canonicalConversation(value) { browser.load(URLRequest(url:target,timeoutInterval:30));return }
        #endif
        browser.load(URLRequest(url: URL(string: "https://chatgpt.com/")!, timeoutInterval: 30))
    }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        setInteractive(navigationController?.presentingViewController != nil)
        watchAuthentication()
        browser.setNeedsLayout(); browser.layoutIfNeeded()
        // A cold offscreen WebKit load can remain provisional. Start it again
        // once visible, without reloading a committed sign-in page or active turn.
        if pendingChat == nil && !isNavigatingForRelay && !documentCommitted && (browser.url == nil || (browser.url?.host == "chatgpt.com" && browser.url?.path == "/")) {
            browser.stopLoading(); loadHome()
        }
        Task { @MainActor [weak self] in
            guard let self else { return }
            try? await Task.sleep(for: .seconds(2))
            guard self.view.window != nil, self.pendingChat == nil, !self.isNavigatingForRelay, !self.browser.isLoading else { return }
            let blank = (try? await self.browser.evaluateJavaScript("!document.body || document.body.childElementCount === 0")) as? Bool ?? true
            if blank { self.loadHome() }

        }
    }
    #if DEBUG
    private var remoteMirrorTestStarted = false
    private func inspectPageForTest() {
        if ProcessInfo.processInfo.arguments.contains("-UITestInspectSecureSurface") {
            Task { @MainActor [weak self] in
                for _ in 0..<120 {
                    try? await Task.sleep(for:.seconds(1));guard let self else{return}
                    let script = #"""
                    (()=>{const visible=n=>!!n.getClientRects().length;const shape=n=>({tag:n.tagName,id:n.id,role:n.getAttribute('role'),class:n.className,rect:n.getBoundingClientRect().toJSON()});const seeds=[...document.querySelectorAll('form,[role=dialog],input[type=password],button')].filter(visible).filter(n=>n.matches('form,[role=dialog],input[type=password]')||/^(Open cloud browser|Take over|Take over to sign in|Sign in on web page|Return control|I.m done|Sign in|Allow|Approve)$/i.test((n.getAttribute('aria-label')||n.innerText||'').trim()));return JSON.stringify({host:location.hostname,handoffOpened:!!window.__plannerWebsiteHandoffOpened,controlRequested:!!window.__plannerWebsiteControlRequested,bodyInert:document.body.inert,cloudEntries:[...document.querySelectorAll('button,a[href]')].filter(n=>/cloud browser/i.test(n.innerText||'')).map(n=>({label:n.getAttribute('aria-label'),text:n.innerText,textContent:n.textContent,current:window.__plannerSignInCurrent?.(n,true),rect:n.getBoundingClientRect().toJSON()})),iframes:[...document.querySelectorAll('iframe')].map(f=>({origin:(()=>{try{return new URL(f.src,location.href).origin}catch{return 'unknown'}})(),allow:f.allow,rect:f.getBoundingClientRect().toJSON()})),streamConnecting:document.body.innerText.includes('Connecting to ChatGPT'),media:[...document.querySelectorAll('video')].map(v=>({paused:v.paused,rect:v.getBoundingClientRect().toJSON(),opacity:getComputedStyle(v).opacity,readyState:v.readyState,width:v.videoWidth,height:v.videoHeight,muted:v.muted,error:v.error?.code||null,tracks:v.srcObject?.getTracks?.().map(t=>({kind:t.kind,readyState:t.readyState,enabled:t.enabled,muted:t.muted}))||[]})),canvases:[...document.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height})),surfaces:seeds.map(n=>({node:shape(n),buttons:[...n.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText||'').trim()),inputs:[...n.querySelectorAll('input')].map(i=>({type:i.type})),parents:(()=>{const a=[];for(let p=n.parentElement;p&&a.length<6;p=p.parentElement)a.push(shape(p));return a})()}))})})()
                    """#
                    if let value=try? await self.browser.evaluateJavaScript(script) as? String,let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first{try? value.write(to:folder.appendingPathComponent("SecureSurfaceStructure.json"),atomically:true,encoding:.utf8)}
                }
            }
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestInspectDraftMetadata") {
            Task { @MainActor [weak self] in
                try? await Task.sleep(for:.seconds(4));guard let self else{return}
                if let draft=try? await self.inspectDraft(),let text=draft["text"] as? String {
                    let hash=SHA256.hash(data:Data(text.trimmingCharacters(in:.whitespacesAndNewlines).utf8)).map{String(format:"%02x",$0)}.joined()
                    let confirmed=UserDefaults.standard.stringArray(forKey:"chatgpt-confirmed-project-drafts:"+self.account+":Test") ?? []
                    var values:[String:Any] = ["length":text.count,"manual":draft["manual"] as? Bool ?? false,"confirmedSubmittedDraft":confirmed.contains(hash),"hasRelayReceipt":text.hasPrefix("[Planner relay receipt:"),"isConversation":self.canonicalConversation(self.browser.url?.absoluteString) != nil]
                    values["hasRequestMarker"]=text.contains("Current user request:");values["hasResponseMarker"]=text.contains("Planner relay response ID:")
                    if let match=text.range(of:#"Planner relay response ID: [a-fA-F0-9-]{36}\."#,options:[.regularExpression,.backwards]),let request=text.range(of:#"Current user request:\s*\n"#,options:[.regularExpression,.backwards]){
                        let body=String(text[request.upperBound...]),end=[body.range(of:"File delivery (only when returning requested files):")?.lowerBound,body.range(of:"Planner relay response ID:")?.lowerBound].compactMap{$0}.min()
                        values["turnId"]=String(text[match]).replacingOccurrences(of:"Planner relay response ID: ",with:"").dropLast().description
                        if let end {let prompt=String(body[..<end]).trimmingCharacters(in:.whitespacesAndNewlines);values["promptLength"]=prompt.count;values["promptDigest"]=SHA256.hash(data:Data(prompt.utf8)).map{String(format:"%02x",$0)}.joined()}
                    }
                    if let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first {try? JSONSerialization.data(withJSONObject:values).write(to:folder.appendingPathComponent("DraftMetadata.json"),options:.atomic)}
                }
            }
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestInspectModels") {
            Task { @MainActor [weak self] in
                try? await Task.sleep(for:.seconds(5));guard let self else{return}
                do{var result=try await self.modelMenu(operation:"open",id:nil);if let wanted=ProcessInfo.processInfo.environment["PLANNER_TEST_MODEL_OPTION"],let options=result["options"] as? [[String:Any]],let option=options.first(where:{$0["label"] as? String == wanted}),let id=option["id"] as? String {result=try await self.modelMenu(operation:"choose",id:id)};if ProcessInfo.processInfo.arguments.contains("-UITestModelSlider"),let ranges=result["sliders"] as? [[String:Any]],let range=ranges.first,let id=range["id"] as? String,let old=range["value"] as? Int,let max=range["max"] as? Int {let next=old<max ? old+1 : old-1;_ = try await self.modelMenu(operation:"adjust",id:id,value:next);result=try await self.modelMenu(operation:"adjust",id:id,value:old)};if ProcessInfo.processInfo.arguments.contains("-UITestModelFast"),let options=result["options"] as? [[String:Any]],let first=options.first(where:{($0["label"] as? String ?? "").lowercased().range(of:"(fast|standard) mode",options:.regularExpression) != nil}),let id=first["id"] as? String,let label=first["label"] as? String {_ = try await self.modelMenu(operation:"choose",id:id);let changed=try await self.modelMenu(operation:"open",id:nil);guard let changedOptions=changed["options"] as? [[String:Any]],let inverse=changedOptions.first(where:{($0["label"] as? String ?? "").lowercased().range(of:"(fast|standard) mode",options:.regularExpression) != nil&&(($0["selected"] as? Bool != first["selected"] as? Bool)||$0["label"] as? String != label)}),let inverseId=inverse["id"] as? String else {throw NativeError("Fast mode change was not confirmed.")};_ = try await self.modelMenu(operation:"choose",id:inverseId);result=try await self.modelMenu(operation:"open",id:nil);result["fastModeRestored"]=true};if ProcessInfo.processInfo.arguments.contains("-UITestModelFastOff"),let options=result["options"] as? [[String:Any]],let fast=options.first(where:{($0["label"] as? String ?? "").lowercased().range(of:"(fast|standard) mode",options:.regularExpression) != nil}),fast["selected"] as? Bool == true,let id=fast["id"] as? String {_ = try await self.modelMenu(operation:"choose",id:id);result=try await self.modelMenu(operation:"open",id:nil)};result["sliderDebug"]=try? await self.browser.evaluateJavaScript("[...document.querySelectorAll('[role=slider],input[type=range]')].map(n=>({html:n.outerHTML,parent:n.parentElement?.parentElement?.outerHTML.slice(0,10000),rect:n.getBoundingClientRect().toJSON(),hidden:n.closest('[aria-hidden=true]')?.tagName}))");if let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first{try JSONSerialization.data(withJSONObject:result).write(to:folder.appendingPathComponent("ChatGPTModelOptions.json"),options:.atomic)};self.status.text="Model controls ready"}catch{self.status.text="Model controls: "+error.localizedDescription}
            }
        }
        if ProcessInfo.processInfo.arguments.contains("-UITestInspectUpload") {
            Task { @MainActor [weak self] in
                try? await Task.sleep(for:.seconds(4));guard let self else{return}
                let script = #"""
                (()=>{const shape=()=>[...document.querySelectorAll('input[type=file]')].map(n=>({accept:n.accept,multiple:n.multiple,id:n.id,disabled:n.disabled,form:n.closest('form')?.id,visible:!!n.getClientRects().length}));const before=shape();const add=[...document.querySelectorAll('button')].find(n=>n.getClientRects().length&&/^(Add files and more|Attach files|Add photos & files)$/i.test(n.getAttribute('aria-label')||n.innerText||''));add?.click();return JSON.stringify({before,after:shape(),labels:[...document.querySelectorAll('[role=menuitem]')].map(n=>n.innerText)})})()
                """#
                if let value=try? await self.browser.evaluateJavaScript(script) as? String,let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first{try? value.write(to:folder.appendingPathComponent("UploadControls.json"),atomically:true,encoding:.utf8)}
            }
        }
        guard ProcessInfo.processInfo.arguments.contains("-UITestInspectChatGPT") else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            if ProcessInfo.processInfo.arguments.contains("-UITestRemoteMirror"), !self.remoteMirrorTestStarted {
                self.remoteMirrorTestStarted = true
                try? await Task.sleep(for: .seconds(5))
                do {
                    guard self.account == "arin", let value=ProcessInfo.processInfo.environment["PLANNER_TEST_CHAT_URL"], let target=self.canonicalConversation(value), let project=UserDefaults.standard.string(forKey:"chatgpt-project:arin:Test"), let projectURL=URL(string:project), target.path.hasPrefix(projectURL.deletingLastPathComponent().path), let raw=ProcessInfo.processInfo.environment["PLANNER_TEST_REMOTE_PATCH"], let data=raw.data(using:.utf8), let patch=try JSONSerialization.jsonObject(with:data) as? [String:Any] else { throw NativeError("Choose an authorized Test conversation and test patch.") }
                    let result = try await self.mirrorConversation(url:target.absoluteString,patch:patch,expected:nil)
                    self.status.text="Remote test applied: " + String(describing:result)
                } catch { self.status.text="Remote test error: " + error.localizedDescription }
            }
            if ProcessInfo.processInfo.arguments.contains("-UITestEnsureProject") {
                try? await Task.sleep(for: .seconds(3))
                do { let url = try await self.ensureRelayProject(); self.status.text = "Test project ready: " + (url?.absoluteString ?? "guest") }
                catch { self.status.text = "Test project error: " + error.localizedDescription }
            }
            if ProcessInfo.processInfo.arguments.contains("-UITestInspectMirror") {
                try? await Task.sleep(for: .seconds(5))
                do { let value = try await self.browser.plannerCallAsyncJavaScript(self.mirrorScript, arguments:["operation":"read","url":self.browser.url?.absoluteString ?? "","title":"","expected":NSNull()], in:nil, contentWorld:.page); self.status.text="Mirror read: " + String(describing:value) }
                catch { self.status.text="Mirror error: " + error.localizedDescription }
            }
            for _ in 0..<100 {
            try? await Task.sleep(for: .seconds(1))
            let script = #"""
            (()=>{const visible=n=>!!n.getClientRects().length;return JSON.stringify({path:location.pathname,title:document.title,downloadText:[...document.querySelectorAll('p,a,button,span')].filter(n=>/^Download verification/.test(n.textContent.trim())).slice(-5).map(n=>{const c=n.cloneNode(true);[c,...c.querySelectorAll('[href],[src]')].forEach(x=>{x.removeAttribute('href');x.removeAttribute('src')});return c.outerHTML.slice(0,5000)}),downloads:[...document.querySelectorAll('a[href]')].filter(n=>/download|verification|sandbox|mnt|estuary/i.test(n.innerText+' '+n.getAttribute('href'))).map(n=>({text:n.innerText,path:(()=>{try{return new URL(n.href,location.href).pathname}catch{return 'invalid'}})(),download:n.getAttribute('download'),html:n.cloneNode(false).outerHTML.replace(/href=\"[^\"]*\"/g,'')})),headerButtons:[...document.querySelectorAll('header button')].map(n=>n.outerHTML.slice(0,2500)),bodyInert:document.body.inert,inertNodes:[...document.querySelectorAll('[inert],[aria-hidden="true"]')].filter(n=>n.querySelector('button[aria-label="Chat actions"]')).map(n=>n.outerHTML.slice(0,500)),composerHTML:document.querySelector('#prompt-textarea,[role="textbox"][contenteditable="true"],textarea')?.outerHTML.slice(0,8000),buttons:[...document.querySelectorAll('button')].filter(visible).map(n=>({label:n.getAttribute('aria-label')||n.innerText||'',testid:n.getAttribute('data-testid'),title:n.getAttribute('title')})),inputs:[...document.querySelectorAll('input:not([type=password]),textarea')].filter(visible).map(n=>({placeholder:n.placeholder,label:n.getAttribute('aria-label'),type:n.type})),projects:[...document.querySelectorAll('a[href]')].filter(n=>/project|Test/i.test(n.href+' '+n.innerText)).map(n=>({label:n.innerText,url:n.href})),dialogs:[...document.querySelectorAll('[role=dialog]')].map(n=>n.innerText.slice(0,1500)),menus:[...document.querySelectorAll('[role=menu],[data-radix-popper-content-wrapper]')].map(n=>({text:n.innerText,html:n.outerHTML.slice(0,12000)})),actions:[...document.querySelectorAll('button[aria-label="Chat actions"]')].map(n=>({html:n.outerHTML,rect:n.getBoundingClientRect().toJSON(),hit:document.elementFromPoint(n.getBoundingClientRect().x+10,n.getBoundingClientRect().y+10)?.outerHTML.slice(0,1000)}))})})()
            """#
            if let text = try? await self.browser.evaluateJavaScript(script) as? String, let data = text.data(using: .utf8), let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first { try? data.write(to: folder.appendingPathComponent("ChatGPTPageInspection.json"), options: .atomic) }
            }
        }
    }
    #endif
    var returnAfterAuthentication = false
    var returnAfterWebsiteInteraction = false
    private var observedWebsiteInteraction = false
    private var authenticationWatch: Task<Void, Never>?
    private func watchAuthentication() {
        authenticationWatch?.cancel()
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-UITestInspectChatGPT") { return }
        #endif
        authenticationWatch = Task { @MainActor [weak self] in
            guard let self else { return }; var verified = 0
            while !Task.isCancelled, self.navigationController?.presentingViewController != nil {
                if self.presentedViewController != nil { verified = 0; try? await Task.sleep(for: .seconds(1)); continue }
                if self.gmailAccountManagement {
                    if await self.gmailAccountsChanged() { self.onClose?(); return }
                    try? await Task.sleep(for:.seconds(1)); continue
                }
                await self.refreshSiteSignIn()
                if let state = try? await self.snapshot() {
                    if state["guest"] as? Bool == true || state["needsLogin"] as? Bool == true || self.browser.url?.host != "chatgpt.com" { self.returnAfterAuthentication = true }
                    if state["interaction"] as? Bool == true {self.observedWebsiteInteraction=true}
                    if !self.siteSignInMode && (self.returnAfterAuthentication || (self.returnAfterWebsiteInteraction && self.observedWebsiteInteraction)) && !self.siteSignInSurfaceActive && state["interaction"] as? Bool != true && (state["ready"] as? Bool == true || state["running"] as? Bool == true) && state["guest"] as? Bool == false && state["needsLogin"] as? Bool != true { verified += 1 } else { verified = 0 }
                    if verified >= 2 { self.returnAfterAuthentication = false; self.returnAfterWebsiteInteraction = false; self.onClose?(); return }
                }
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }
    override func viewDidDisappear(_ animated: Bool) { super.viewDidDisappear(animated); authenticationWatch?.cancel(); authenticationWatch = nil }
    // BEGIN_CHAT_PROJECT_SCRIPT
    private static var projectScript: String { #"""
// Visible ChatGPT project controls only. No private API, auth token or cookies.
const visible=n=>n&&n.getClientRects().length&&!n.closest('[aria-hidden="true"]');
const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
const buttons=()=>[...document.querySelectorAll('button')].filter(visible);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,message)=>{for(let i=0;i<100;i++){const value=fn();if(value)return value;await pause(100)}throw Error(message)};
if(location.origin!=='https://chatgpt.com')throw Error('Return to the signed-in ChatGPT session.');
if(buttons().some(n=>/^(Log in|Sign in)$/i.test(label(n))))throw Error('Sign in to ChatGPT to use the Test project.');
if(!buttons().some(n=>label(n)==='Project actions for '+projectName||label(n)==='Add new project')){
 const show=buttons().find(n=>/^(Show|Open) sidebar$/i.test(label(n)));show?.click();await pause(500);
}
let created=false;
if(!buttons().some(n=>label(n)==='Project actions for '+projectName)){
 const add=buttons().find(n=>label(n)==='Add new project');if(!add)throw Error('ChatGPT project controls are unavailable. No chat was sent outside Test.');add.click();
 const input=await wait(()=>[...document.querySelectorAll('[role="dialog"] input[type="text"]')].find(visible),'Project name field was not found.');
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,projectName);
 input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:projectName}));input.dispatchEvent(new Event('change',{bubbles:true}));
 const create=await wait(()=>buttons().find(n=>/^Create project$/i.test(label(n))&&!n.disabled),'Project creation did not become available.');create.click();
 await wait(()=>buttons().some(n=>label(n)==='Project actions for '+projectName)||![...document.querySelectorAll('[role="dialog"] input[type="text"]')].some(visible),'ChatGPT did not confirm project creation.');
 created=true;await pause(600);
}
const projectButton=buttons().find(n=>label(n)==='Project actions for '+projectName);
if(projectButton){
 const row=projectButton.closest('li,[role="listitem"]')||projectButton.parentElement.parentElement;
 const named=[...row.querySelectorAll('a,button,[role="button"],span,div')].filter(n=>visible(n)&&(n.innerText||'').trim()===projectName).sort((a,b)=>a.querySelectorAll('*').length-b.querySelectorAll('*').length);
 const target=named[0];if(!target)throw Error('The Test project row could not be opened.');target.click();await pause(500);
}else{
 const newChat=buttons().find(n=>label(n)==='New chat in '+projectName);if(newChat)newChat.click();
}
await wait(()=>/^\/g\/[A-Za-z0-9_-]+\/project$/.test(location.pathname),'The Test project destination was not confirmed.');
const close=buttons().find(n=>/^Close sidebar$/i.test(label(n)));close?.click();
return {url:location.origin+location.pathname,name:projectName,created};
"""# }
    // END_CHAT_PROJECT_SCRIPT
    private func ensureRelayProject() async throws -> URL? {
        let current = try await snapshot()
        guard current["guest"] as? Bool != true else { return nil }
        let key = "chatgpt-project:" + account + ":Test"
        if let cached = UserDefaults.standard.string(forKey: key), let url = URL(string: cached), url.scheme == "https", url.host == "chatgpt.com", url.path.range(of: "^/g/[A-Za-z0-9_-]+/project$", options:.regularExpression) != nil { return url }
        let draft = try await inspectDraft()
        guard (draft["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw NativeError("ChatGPT has an unsent draft. Review it before setting up the Test project.") }
        setInteractive(true); defer { setInteractive(false) }
        guard let result = try await browser.plannerCallAsyncJavaScript(Self.projectScript, arguments: ["projectName": "Test"], in: nil, contentWorld: .page) as? [String: Any], let value = result["url"] as? String, let url = URL(string: value), url.host == "chatgpt.com", url.path.range(of: "^/g/[A-Za-z0-9_-]+/project$", options:.regularExpression) != nil else { throw NativeError("The Test project could not be confirmed. No message was sent outside it.") }
        UserDefaults.standard.set(url.absoluteString, forKey: key)
        return url
    }
    // BEGIN_CHAT_COMPOSER_READER
    private static var composerReader: String { #"""
// WebKit innerText can include CSS-generated placeholder text. It is not a draft.
window.__plannerComposer=()=>{const visible=n=>n&&n.getClientRects().length;return (window.__plannerCodexCloud?[...document.querySelectorAll('[data-codex-composer="true"][contenteditable="true"]')].find(visible):null)||[...document.querySelectorAll('#prompt-textarea,[data-composer-markdown][contenteditable="true"]')].find(visible)||[...document.querySelectorAll('[role="textbox"][contenteditable="true"],textarea')].find(visible)};
window.__plannerComposerText=box=>{
 if(!box)return '';if(box.tagName==='TEXTAREA')return box.value;
 const clean=box.cloneNode(true);
 // Ignore suggestion decorations but retain real text and account mentions.
 for(const node of clean.querySelectorAll('[contenteditable="false"],[data-suggestion],[data-ghost-text],[data-testid*="suggestion"]')){
  if(node.matches('[data-suggestion],[data-ghost-text],[data-testid*="suggestion"]')||/Press\s+Tab\s+to\s+accept/i.test(node.textContent||''))node.remove();
 }
 // innerText adds layout-dependent blank lines between editor paragraphs.
 // Serialize editor blocks instead so draft verification preserves exact input.
 const read=(node,root=false)=>{
  if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';
  if(node.nodeType!==Node.ELEMENT_NODE)return '';
  if(node.tagName==='BR')return '\n';
  const block=['P','DIV','PRE'].includes(node.tagName),placeholder=block&&!node.textContent&&node.childNodes.length===1&&node.firstChild?.nodeName==='BR';
  const text=placeholder?'':[...node.childNodes].map(child=>read(child)).join('');
  return !root&&block?text+'\n':text;
 };
 const text=read(clean,true).replace(/\n$/,'');return (clean.textContent||'').trim()?text:'';
};
// Completed transcript cards must not masquerade as an active sign-in prompt.
window.__plannerSignInCurrent=(node,allowCompleted=false)=>{
 if(!node?.getClientRects().length||node.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]'))return false;
 if(node.closest('[aria-modal="true"]'))return true;
 const turn=node.closest('[data-turn-key],[data-testid^="conversation-turn"],[data-message-author-role],[data-markdown-text-style],article');
 if(!turn)return true;
 const messages=[...document.querySelectorAll('[data-turn-key],[data-message-author-role],[data-markdown-text-style]')];
 const latest=messages.at(-1);
 if(latest&&!turn.contains(latest)&&!latest.contains(turn)&&(turn.compareDocumentPosition(latest)&Node.DOCUMENT_POSITION_FOLLOWING))return false;
 return allowCompleted===true||(!turn.closest('[data-talvt-turn-state="complete"]')&&!turn.querySelector('[data-talvt-turn-state="complete"]'));
};
window.__plannerCredentialInput=n=>n?.matches('input:not([type=hidden]):not([type=checkbox]):not([type=radio])')&&(n.matches('input[type=password],input[autocomplete=one-time-code]')||/passcode|verification code|security code|one.time.code/i.test([n.getAttribute('aria-label'),n.getAttribute('placeholder'),n.getAttribute('name'),n.id,...[...(n.labels||[])].map(label=>label.textContent)].filter(Boolean).join(' ')));
window.__plannerSignInState=()=>{
 const active=window.__plannerSignInCurrent,label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
 const buttons=[...document.querySelectorAll('button')].filter(active);
 const credentialRequired=buttons.some(n=>/^(Use saved account|Use saved details)$/i.test(label(n)))||[...document.querySelectorAll('input')].some(n=>active(n)&&window.__plannerCredentialInput(n));
 const secureForm=credentialRequired||buttons.some(n=>/^(Open cloud browser|Take over|Take over to sign in|Sign in on web page|Return control|I.m done|Use saved account|Other sign-in options)$/i.test(label(n)))||[...document.querySelectorAll('form,[role="dialog"]')].filter(active).some(n=>/sign in to [a-z0-9.-]+[.][a-z]{2,}/i.test(n.innerText));
 const approvalChoice=/^(Allow|Allow once|Allow for all sites|Approve|Continue)$/i;
 const approval=[...document.querySelectorAll('button')].filter(n=>active(n,true)&&!n.disabled&&n.getAttribute('aria-disabled')!=='true'&&approvalChoice.test(label(n))).some(button=>{for(let node=button.parentElement,depth=0;node&&node!==document.body&&depth<6;node=node.parentElement,depth++){if(/allow[\s\S]*?access|browser access|access to|visit site/i.test(node.innerText)&&([...node.querySelectorAll('button')].some(b=>/^Deny$/i.test(label(b)))||node.matches('[role="dialog"],[role="alertdialog"]')))return true;if(node.matches('main,article,[data-turn-key]'))break}return false});
 return {secureForm,credentialRequired,approval,interaction:secureForm||approval};
};
window.__plannerScrollLatest=()=>{
 const jump=node=>{const previous=node.style.scrollBehavior;node.style.scrollBehavior='auto';node.scrollTop=node.scrollHeight;node.style.scrollBehavior=previous};
 const seed=[...document.querySelectorAll('[data-turn-key],[data-message-author-role="user"],[data-content-search-unit-key$=":user"],[data-markdown-text-tone="user-message"]')].at(-1);
 for(let node=seed?.parentElement;node;node=node.parentElement){if(node.scrollHeight>node.clientHeight+1&&/auto|scroll/.test(getComputedStyle(node).overflowY))jump(node)}
 const root=document.scrollingElement;if(root&&root.scrollHeight>root.clientHeight+1)jump(root);
};
window.__plannerHumanDraft=false;
for(const type of ['input','keydown','pointerdown'])document.addEventListener(type,event=>{const box=window.__plannerComposer();if(event.isTrusted&&!window.__plannerRelayEditing&&box?.contains(event.target))window.__plannerHumanDraft=true},true);
"""# }
    // END_CHAT_COMPOSER_READER
    // BEGIN_CHAT_DELETION_OBSERVER
    private static var deletionObserver: String { #"""
// Record only an explicit per-conversation Delete confirmation in this browser.
// Sidebar absence, failed loads, bulk-delete controls, and logout are ignored.
window.__plannerMirrorDeleted={};
let pending=null;
const check=()=>{
 if(!pending)return;
 const statuses=[...document.querySelectorAll('[role="status"],[role="alert"]')].map(n=>n.innerText||'').join('\n');
 if(/failed|unable|error|try again/i.test(statuses)){pending=null;return}
 if(/chat deleted|conversation deleted/i.test(statuses)||(location.pathname!==pending.path&&!document.querySelector('[role="alertdialog"] button'))){
  window.__plannerMirrorDeleted[pending.path]={title:pending.title,deleted:true};pending=null;
 }
};
document.addEventListener('click',event=>{
 const button=event.target.closest?.('button'),dialog=button?.closest('[role="dialog"],[role="alertdialog"]');
 if(!button||!dialog||!/^Delete(?: chat)?$/i.test((button.getAttribute('aria-label')||button.innerText||'').trim())||!/delete/i.test(dialog.innerText)||!/^\/(?:g\/[A-Za-z0-9_-]+\/)?c\/[A-Za-z0-9_-]+$/.test(location.pathname))return;
 pending={path:location.pathname,title:document.title.replace(/\s*[-|–]\s*ChatGPT$/i,'').trim().slice(0,120)};
 setTimeout(check,500);
},true);
document.addEventListener('DOMContentLoaded',()=>new MutationObserver(check).observe(document.documentElement,{childList:true,subtree:true}));
"""# }
    // END_CHAT_DELETION_OBSERVER
    // BEGIN_CHAT_MIRROR_SCRIPT
    private var mirrorScript: String { #"""
// Only public page controls; no fetch, tokens, cookies, or private endpoints.
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const visible=n=>{if(!n||n.closest('[aria-hidden="true"],[inert]'))return false;const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&s.visibility!=='hidden'&&s.display!=='none'&&Number(s.opacity)>0};
const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
const same=()=>location.origin==='https://chatgpt.com'&&location.pathname.split('/c/')[1]===new URL(url).pathname.split('/c/')[1];
if(!same())throw Error('The ChatGPT conversation changed. Sync was stopped.');
if([...document.querySelectorAll('button')].filter(visible).some(n=>/^(Log in|Sign in)$/i.test(label(n))))throw Error('Sign in to ChatGPT to sync saved conversations. Guest chats have no sidebar.');
const find=async(fn,message)=>{for(let i=0;i<50;i++){const value=fn();if(value)return value;await pause(100)}throw Error(message)};
const menuItems=()=>[...document.querySelectorAll('[role="menuitem"]')].filter(visible);
const escape=()=>{for(const type of ['keydown','keyup'])document.activeElement?.dispatchEvent(new KeyboardEvent(type,{key:'Escape',code:'Escape',bubbles:true}))};
const openMenu=async()=>{
 if(document.querySelector('[role="alertdialog"], [role="dialog"][data-state="open"] input'))throw Error('Close the ChatGPT dialog before syncing.');
 let items=menuItems();if(items.length){escape();await pause(100)}
 const foreground=[...document.querySelectorAll('[role="dialog"]')].filter(visible).reverse().find(n=>n.querySelector('button[aria-label="Chat actions"],button[data-testid="conversation-options-button"]'));
 const scope=foreground||document;
 const conversationButton=()=>{
  const currentTitle=document.title.replace(/^🐴\s*/,'').replace(/^ChatGPT\s*[-|–]\s*/i,'').replace(/\s*[-|–]\s*ChatGPT$/i,'').trim();
  const candidates=[...scope.querySelectorAll('button')].filter(n=>visible(n)&&(n.dataset.testid==='conversation-options-button'||/^(Chat actions|Conversation actions|Conversation options|Open conversation options|Open conversation menu)$/i.test(label(n))||(n.closest('header')&&n.getAttribute('aria-haspopup')==='menu'&&currentTitle&&!/^ChatGPT$/i.test(currentTitle)&&label(n)===currentTitle)));
  // Sidebar rows also expose Chat actions. Prefer the current conversation's
  // header, and never guess between multiple unrelated conversation triggers.
  const header=candidates.filter(n=>n.closest('header,[data-testid="conversation-header"]')&&!n.closest('nav,aside'));
  return header.length===1?header[0]:candidates.length===1?candidates[0]:null;
 };
 const button=await find(conversationButton,'ChatGPT conversation controls were not recognized. Open the session to check this chat.');button.focus();
 // A saved page may render before its menu handlers hydrate. Retry only a
 // verified closed trigger; never toggle an already open menu closed.
 for(let i=0;i<30;i++){
  if(menuItems().length)return menuItems();
  if(button.getAttribute('aria-expanded')!=='true'){
   if(button.hasAttribute('aria-haspopup')){button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,pointerId:1,isPrimary:true,pointerType:'mouse',ctrlKey:false}));await pause(150)}
   if(!menuItems().length&&button.getAttribute('aria-expanded')!=='true')button.click();
  }
  await pause(250);
 }
 throw Error('ChatGPT did not open this conversation menu.');
};
const titleText=()=>document.title.replace(/^🐴\s*/,'').replace(/^ChatGPT\s*[-|–]\s*/i,'').replace(/\s*[-|–]\s*ChatGPT$/i,'').trim();
const read=async()=>{
 if(!same())throw Error('The ChatGPT conversation changed. Sync was stopped.');
 const items=await openMenu(),has=value=>items.some(n=>new RegExp('^'+value+'(?: chat)?$','i').test(label(n)));
 const unarchive=has('Unarchive'),archive=has('Archive');
 const explicitArchived=[...document.querySelectorAll('main [role="alert"],main [role="status"],main button')].filter(visible).some(n=>/^(Unarchive|This (?:chat|conversation) is archived)/i.test(label(n)));
 const title=titleText();escape();
 if(!title||/^ChatGPT$/i.test(title)||(!unarchive&&!archive&&!explicitArchived))throw Error('ChatGPT did not expose verified chat metadata. Missing history is not treated as deletion.');
 return {title:title.slice(0,120),archived:unarchive||explicitArchived,deleted:false};
};
if(operation==='read')return await read();
const before=await read();
if(expected&&['title','archived','deleted'].some(k=>before[k]!==expected[k]))throw Error('This ChatGPT conversation changed while syncing. Refresh and retry.');
const wanted=operation==='rename'?'Rename':operation==='archive'?'Archive':operation==='unarchive'?'Unarchive':operation==='delete'?'Delete':null;
if(!wanted)throw Error('Unsupported conversation operation.');
const items=await openMenu(),item=items.find(n=>new RegExp('^'+wanted+'(?: chat)?$','i').test(label(n)));
if(!item)throw Error('ChatGPT does not expose '+wanted+' for this conversation.');
item.click();
if(operation==='rename'){
 const input=await find(()=>[...document.querySelectorAll('[role="dialog"] input[type="text"],[role="dialog"] input:not([type]),header input[type="text"],header input:not([type])')].find(visible),'ChatGPT rename control was not found.');
 const dialog=input.closest('[role="dialog"]');
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,title);
 input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:title}));input.dispatchEvent(new Event('change',{bubbles:true}));
 await pause(100);
 if(dialog){const save=[...dialog.querySelectorAll('button')].find(n=>/^(Save|Rename)$/i.test(label(n)));if(!save||save.disabled)throw Error('ChatGPT rename could not be submitted.');save.click()}
 else{for(const type of ['keydown','keyup'])input.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',bubbles:true}))}
 await find(()=>titleText()===title,'ChatGPT did not confirm the new title.');return {applied:true};
}
if(operation==='delete'){
 const dialog=await find(()=>[...document.querySelectorAll('[role="alertdialog"],[role="dialog"]')].find(n=>visible(n)&&/delete/i.test(n.innerText)&&[...n.querySelectorAll('button')].some(b=>/^Delete(?: chat)?$/i.test(label(b)))),'ChatGPT delete confirmation was not found.');
 const buttons=[...dialog.querySelectorAll('button')].filter(n=>/^Delete(?: chat)?$/i.test(label(n)));
 if(buttons.length!==1||!same())throw Error('The deletion target could not be verified.');
 buttons[0].click();
 await find(()=>!same()||[...document.querySelectorAll('[role="status"],[role="alert"]')].some(n=>/chat deleted|conversation deleted/i.test(n.innerText)),'ChatGPT did not confirm deletion.');
 return {applied:true,deleted:true};
}
await pause(500);return {applied:true};
"""# }
    // END_CHAT_MIRROR_SCRIPT
    // BEGIN_CHAT_MODEL_MENU
    private static var modelMenuScript: String { #"""
const visible=n=>n&&n.getClientRects().length&&!n.closest('[aria-hidden="true"],[inert]');
const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const escape=()=>{for(const type of ['keydown','keyup'])document.activeElement?.dispatchEvent(new KeyboardEvent(type,{key:'Escape',code:'Escape',bubbles:true}))};
if(location.origin!=='https://chatgpt.com')throw Error('Load the signed-in ChatGPT session first.');
const trigger=()=>{const buttons=[...document.querySelectorAll('button')].filter(n=>visible(n)&&!n.closest('[role=menu],[role=listbox]'));return buttons.find(n=>/^(?:Select effort|Thinking effort|Select thinking effort)$/i.test(label(n))||/^(?:Select effort|Thinking effort)$/i.test((n.innerText||'').trim()))||buttons.find(n=>/^Select ChatGPT model$/i.test(n.getAttribute('aria-label')||''))};
const modelLabelForChoice=n=>/^(?:GPT[- ]|o[134](?:[- ]|$)|ChatGPT)/i.test(label(n));
const menus=()=>[...document.querySelectorAll('[role="menu"],[role="listbox"]')].filter(visible);
const sliders=()=>[...document.querySelectorAll('[role="slider"],input[type="range"]')].filter(n=>n.getClientRects().length&&!n.closest('[inert]')&&visible(n.parentElement));
const items=()=>menus().flatMap(menu=>[...menu.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"]')]).filter(n=>visible(n)&&label(n)&&!n.hasAttribute('disabled')&&n.getAttribute('aria-disabled')!=='true'&&!n.querySelector('[role="slider"],input[type="range"]')&&!/upgrade|pricing|learn more|subscribe|manage subscription/i.test(label(n)));
const registry=window.__plannerModelRegistry ||= {};
const register=n=>{n.dataset.plannerModelOption ||= crypto.randomUUID();registry[n.dataset.plannerModelOption]={label:label(n)};return n.dataset.plannerModelOption};
const overview=async()=>{escape();for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])document.body.dispatchEvent(new MouseEvent(type,{bubbles:true,button:0}));await pause(80);const b=trigger();if(!b)throw Error('Thinking controls are unavailable.');b.focus();if(b.hasAttribute('aria-haspopup'))b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,pointerId:1,isPrimary:true,pointerType:'mouse'}));else b.click();await pause(150)};
if(operation==='close'){escape();window.__plannerModelMenuOpen=false;return {summary:'Model menu closed.',options:[]}}
const button=trigger();if(!button)throw Error('ChatGPT model controls are unavailable. Finish sign-in and load a chat first.');
if(operation==='open'){
 for(const menu of menus()){menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}))}
 escape();await pause(100);
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])document.body.dispatchEvent(new MouseEvent(type,{bubbles:true,button:0}));
 await pause(150);button.focus();if(button.hasAttribute('aria-haspopup')){button.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,pointerId:1,isPrimary:true,pointerType:'mouse'}));await pause(150)}if(!menus().length)button.click();window.__plannerModelMenuOpen=true;
}else if(operation==='choose'){
 if(!window.__plannerModelMenuOpen)throw Error('Reopen the model menu before choosing an option.');
 let matching=items().filter(n=>n.dataset.plannerModelOption===id);if(!matching.length&&registry[id]){await overview();matching=items().filter(n=>label(n)===registry[id].label);if(!matching.length){const select=items().find(n=>/^Select model$/i.test(label(n)));if(select){select.click();await pause(150);matching=items().filter(n=>label(n)===registry[id].label)}}}
 if(matching.length!==1)throw Error('Model options changed. Refresh before choosing.');if(modelLabelForChoice(matching[0]))window.__plannerSelectedModel=label(matching[0]);matching[0].click();
}else if(operation==='adjust'){
 let slider=sliders().find(n=>n.dataset.plannerModelOption===id);
 if(!slider){
  await overview();
  for(let attempt=0;attempt<15&&!slider;attempt++){
   const candidates=sliders().filter(n=>registry[id]?label(n)===registry[id].label:/thinking|effort/i.test(label(n)));
   if(candidates.length===1)slider=candidates[0];else if(!registry[id]&&sliders().length===1)slider=sliders()[0];
   if(!slider)await pause(100);
  }
 }
 if(!slider||!Number.isInteger(value))throw Error('Thinking controls are unavailable. Reopen the picker and try again.');
 register(slider);

 const number=k=>Number(slider.getAttribute(k));const min=number('aria-valuemin'),max=number('aria-valuemax');if(value<min||value>max)throw Error('Choose a supported thinking level.');
 slider.focus();for(let i=0;i<20&&number('aria-valuenow')!==value;i++){const key=number('aria-valuenow')<value?'ArrowRight':'ArrowLeft';slider.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true}));await pause(80)}
 if(number('aria-valuenow')!==value)throw Error('ChatGPT did not confirm the thinking level.');
}else throw Error('Unsupported model action.');
for(let i=0;i<30&&!items().length;i++){await pause(100);if(operation==='choose'&&!menus().length)break}
await pause(250);
const checked=n=>n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-selected')==='true'||n.getAttribute('aria-pressed')==='true'||n.dataset.state==='checked';
const modelLabel=n=>/^(?:GPT[- ]|o[134](?:[- ]|$)|ChatGPT)/i.test(label(n));
let selectedModel=items().find(n=>checked(n)&&modelLabel(n));
if(selectedModel)window.__plannerSelectedModel=label(selectedModel);
if(operation==='open'&&!selectedModel){
 const select=items().find(n=>/^Select model$/i.test(label(n)));
 if(select)return {selectedModel:window.__plannerSelectedModel||'',sliders:sliders().map(n=>{register(n);return {id:n.dataset.plannerModelOption,label:n.getAttribute('aria-label')||'Thinking',min:Number(n.getAttribute('aria-valuemin')),max:Number(n.getAttribute('aria-valuemax')),value:Number(n.getAttribute('aria-valuenow')),text:n.getAttribute('aria-valuetext')||''}}),summary:(trigger()?.innerText||'').trim(),options:items().map(n=>{register(n);return {id:n.dataset.plannerModelOption,label:label(n),selected:checked(n),submenu:!!n.getAttribute('aria-haspopup')}})};
}

const options=items().map(n=>{register(n);return {id:n.dataset.plannerModelOption,label:label(n).slice(0,240),selected:n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-selected')==='true'||n.getAttribute('aria-pressed')==='true'||n.dataset.state==='checked'||(/(fast|standard) mode/i.test(label(n))&&menus().some(m=>m.querySelector('[data-fast-mode="true"]'))),submenu:!!n.getAttribute('aria-haspopup')}});
if(operation==='open'&&!options.length)throw Error('ChatGPT did not expose model options. No model was changed.');
const ranges=sliders().map(n=>{register(n);return {id:n.dataset.plannerModelOption,label:n.getAttribute('aria-label')||'Thinking',min:Number(n.getAttribute('aria-valuemin')),max:Number(n.getAttribute('aria-valuemax')),value:Number(n.getAttribute('aria-valuenow')),text:n.getAttribute('aria-valuetext')||''}});
return {selectedModel:window.__plannerSelectedModel||'',sliders:ranges,summary:(trigger()?.innerText||'ChatGPT model settings').trim().split('\n').slice(0,2).join(' · ').slice(0,240),options};
"""# }
    // END_CHAT_MODEL_MENU
    func modelMenu(operation:String,id:String?,value:Int? = nil,url:String? = nil,newChat:Bool = false) async throws -> [String:Any] {
        if operation == "open", url != nil || newChat {
            guard pendingChat == nil else {throw NativeError("Finish the current reply before changing models.")}
            try await requireCleanDraft("Review the ChatGPT draft before changing conversations.")
            let project=try await ensureRelayProject()
            let target=canonicalConversation(url) ?? (newChat ? project : nil)
            if let target {
                if let project,!Self.belongsToProject(target,project:project){throw NativeError("This conversation is outside the Test project.")}
                if browser.url?.path != target.path{documentCommitted=false;browser.load(URLRequest(url:target,timeoutInterval:30))}
                var ready=false
                for _ in 0..<40{let state=try await snapshot();if documentCommitted,!browser.isLoading,browser.url?.path == target.path,state["ready"] as? Bool == true,(newChat || (state["count"] as? Int ?? 0)>0){ready=true;break};try await Task.sleep(for:.milliseconds(500))}
                guard ready else {throw NativeError("Wait for this ChatGPT conversation to load before changing its model.")}
            } else if url != nil {throw NativeError("Choose a valid linked ChatGPT conversation.")}
        }
        let state=try await snapshot()
        guard pendingChat == nil,state["running"] as? Bool != true,state["interaction"] as? Bool != true else {throw NativeError("Finish the current reply or secure sign-in before changing models.")}
        setInteractive(true);defer{setInteractive(false)}
        return try await browser.plannerCallAsyncJavaScript(Self.modelMenuScript,arguments:["operation":operation,"id":id as Any? ?? NSNull(),"value":value as Any? ?? NSNull()],in:nil,contentWorld:.page) as? [String:Any] ?? [:]
    }
    private static let relayKeyboardScript = #"""
    (()=>{
      const saved=new Map();let suppressed=false;
      const editable=node=>node instanceof HTMLElement&&(node.matches('input,textarea')||node.isContentEditable);
      const prepare=node=>{if(!editable(node)||!suppressed)return;if(!saved.has(node))saved.set(node,node.getAttribute('inputmode'));node.setAttribute('inputmode','none')};
      window.__plannerSetRelayKeyboardSuppressed=value=>{
        suppressed=!!value;
        if(suppressed){document.querySelectorAll('input,textarea,[contenteditable=true]').forEach(prepare);if(editable(document.activeElement)&&!window.__plannerRelayEditing)document.activeElement.blur()}
        else{for(const [node,mode] of saved){if(mode===null)node.removeAttribute('inputmode');else node.setAttribute('inputmode',mode)}saved.clear()}
      };
      const focus=HTMLElement.prototype.focus;
      HTMLElement.prototype.focus=function(...args){prepare(this);if(suppressed&&editable(this)&&!window.__plannerRelayEditing)return;focus.apply(this,args)};
      document.addEventListener('focusin',event=>{prepare(event.target);if(suppressed&&editable(event.target)&&!window.__plannerRelayEditing)queueMicrotask(()=>{if(suppressed&&document.activeElement===event.target&&!window.__plannerRelayEditing)event.target.blur()})},true);
    })();
    """#
    private static let codexCloudScript = #"""
    const visible=n=>n&&n.getClientRects().length;
    const wait=async(read,message)=>{for(let i=0;i<100;i++){const value=read();if(value)return value;await new Promise(r=>setTimeout(r,100))}throw Error(message)};
    if(location.origin!=='https://chatgpt.com')throw Error('Open the signed-in ChatGPT session first.');
    const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
    const buttons=()=>[...document.querySelectorAll('button')].filter(visible);
    const mode=()=>buttons().find(n=>/^Switch mode, current mode: Codex$/i.test(n.getAttribute('aria-label')||'')||n.getAttribute('aria-haspopup')==='menu'&&n.innerText.trim()==='Codex');
    const composer=()=>[...document.querySelectorAll('[data-codex-composer="true"][contenteditable="true"]')].find(visible)||((mode()||location.pathname.startsWith('/local/')&&window.__plannerCodexCloud===true)?[...document.querySelectorAll('textarea,[role="textbox"][contenteditable="true"],[data-composer-markdown][contenteditable="true"]')].find(visible):null);
    if(!fresh){
     if(!location.pathname.startsWith('/local/')||!composer())throw Error('The saved Codex conversation is not ready. No replacement chat was created.');
     window.__plannerCodexCloud=true;return {codex:true,cloud:null};
    }
    const nav=()=>[...document.querySelectorAll('button,a,[role="menuitem"],[role="menuitemradio"]')].find(n=>visible(n)&&!/^Switch mode,/i.test(n.getAttribute('aria-label')||'')&&(n.dataset.sidebarDestination==='builtin:codex'||/^Codex(?:\s+Build, debug, and ship)?$/i.test(n.innerText.trim())));
    const switcher=()=>buttons().find(n=>/^Switch mode, current mode: ChatGPT$/i.test(n.getAttribute('aria-label')||'')||n.getAttribute('aria-haspopup')==='menu'&&n.innerText.trim()==='ChatGPT'||label(n)==='ChatGPT');
    if(!composer()){
     const show=buttons().find(n=>/^(Show|Open) sidebar$/i.test(label(n)));
     if(!nav()&&!switcher()&&show){show.click();await wait(()=>nav()||switcher()||composer(),'The product switcher did not appear. No message was sent.');}
     if(!composer()){
      if(!nav()){const title=await wait(()=>nav()||switcher()||composer(),'The ChatGPT product switcher is unavailable. No message was sent.');if(!nav()&&!composer())title.click();}
      if(!composer()){const codex=await wait(nav,'The dedicated Codex page is unavailable in this ChatGPT session. No message was sent to ChatGPT Work.');codex.click();}
      await wait(composer,'Codex did not open. No message was sent.');
     }
     const close=buttons().find(n=>/^Close sidebar$/i.test(label(n)));close?.click();
     await wait(composer,'Close the Codex sidebar before sending. No message was sent.');
    }
    const tryCloud=[...document.querySelectorAll('button')].find(n=>visible(n)&&(n.getAttribute('aria-label')||n.innerText||'').trim()==='Try cloud');
    if(tryCloud){tryCloud.click();await wait(()=>!visible(tryCloud),'Finish Codex Cloud setup before sending.');}
    if(fresh){
     if(location.pathname.startsWith('/local/'))throw Error('Codex opened an existing chat. Start a new Codex chat before continuing; no message was sent.');
     const locationButton=await wait(()=>[...document.querySelectorAll('button[aria-label="Location"]')].find(visible),'Codex Cloud location control is unavailable. No message was sent.');
     const cloudSelected=()=>!!locationButton.querySelector('use[href*="#codex-icon-cloud-"]');
     if(!cloudSelected()){
      locationButton.click();const cloud=await wait(()=>[...document.querySelectorAll('[role="menuitem"],[role="menuitemradio"],button')].find(n=>visible(n)&&/^Cloud(?:\s|$)/.test(n.innerText||'')),'Choose Cloud in the Codex location menu. No message was sent.');
      cloud.click();await wait(cloudSelected,'Codex Cloud was not confirmed. No message was sent.');
     }
     if(!cloudSelected())throw Error('Codex must use Cloud, not This computer. No message was sent.');
    }
    window.__plannerCodexCloud=true;
    return {codex:true,cloud:fresh?true:null};
    """#
    private var snapshotScript: String { """
    (()=>{const visible=n=>!!n.getClientRects().length;
    const box=window.__plannerComposer();
    const buttons=[...document.querySelectorAll('button')].filter(visible);
    const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
    const {secureForm=false,credentialRequired=false,interaction=false}=window.__plannerSignInState?.()||{};
    // Keep the submitted turn mounted in ChatGPT's virtualized transcript.
    if(window.__plannerPendingPrompt&&!interaction){buttons.find(n=>/^Scroll to bottom$/i.test(label(n)))?.click();window.__plannerScrollLatest?.()}
    const guest=!secureForm&&buttons.some(n=>/^(Log in|Sign in)$/i.test(label(n)));
    const running=buttons.some(n=>/^(Stop|Stop generating|Stop streaming|Pause|Pause task|Stop task)$/i.test(label(n))||n.dataset.testid==='stop-button');
    let raw=[...document.querySelectorAll('[data-message-author-role="assistant"],[data-markdown-text-style="assistant-message"]')];
    raw.push(...[...document.querySelectorAll('[data-local-conversation-final-assistant="true"]')].filter(n=>!n.querySelector('[data-message-author-role="assistant"],[data-markdown-text-style="assistant-message"]')&&n.querySelector('a[download],a[href^="sandbox:"],button[aria-label^="Download "],button[aria-label="Save image"]')));
    if(!raw.length)raw=[...document.querySelectorAll('button[aria-label="Copy response"]')].map(button=>button.closest('li')).filter(Boolean);
    const replies=raw.filter(n=>visible(n)&&!n.closest('[hidden],[aria-hidden=true]')&&!raw.some(other=>other!==n&&other.contains(n)));
    const last=replies.at(-1);const workTurn=last?.closest('[data-turn-key]');let turn=last?.closest('[data-testid^="conversation-turn"],article,li')||last;
    // Work virtualizes older turns. Never attribute a newly mounted historical
    // response to the current request merely because its text/count changed.
    const normalized=value=>(value||'').replace(/\\s+/g,' ').trim();
    const expected=normalized(window.__plannerPendingPrompt);
    let user=workTurn?.querySelector('[data-content-search-unit-key$=":user"]');
    if(!user&&last)user=[...document.querySelectorAll('[data-message-author-role="user"],[data-content-search-unit-key$=":user"],[data-markdown-text-tone="user-message"]')].filter(n=>n.compareDocumentPosition(last)&Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
    const receipt=expected.match(/^\\[Planner relay receipt: [A-F0-9-]{36}\\]/i)?.[0];
    const attributed=!expected||!!user&&normalized(user.textContent).includes(receipt||expected);
    if(expected&&!attributed&&user){const expand=[...user.querySelectorAll('button')].find(n=>/^Show more$/i.test(label(n)));expand?.click()}
    const completionSelector='[data-testid="copy-turn-action-button"],button[aria-label="Copy response"],button[aria-label="Good response"],button[aria-label="Read aloud"]';
    const workFinal=last?.closest('[data-local-conversation-final-assistant="true"]');
    if(workTurn)turn=workTurn;
    for(let node=last,depth=0;!workTurn&&node&&depth<18;node=node.parentElement,depth++){
      const other=[...node.querySelectorAll('[data-message-author-role="assistant"],[data-markdown-text-style="assistant-message"]')].some(n=>n!==last&&!n.contains(last)&&!last.contains(n));
      if(other)break;if(node.querySelector(completionSelector)){turn=node;break}
    }
    // Detached clones have no rendered innerText: serialize block boundaries
    // explicitly instead of concatenating paragraphs/list items via textContent.
    const markdown=node=>{
      if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';
      if(node.nodeType!==Node.ELEMENT_NODE)return '';
      const tag=node.tagName,children=()=>[...node.childNodes].map(markdown).join('');
      if(tag==='BR')return '\\n';
      if(tag==='PRE'){const code=node.querySelector('code'),text=(code||node).textContent||'',language=code?.className?.match(/language-([a-z0-9_-]+)/i)?.[1]||'';const fence='`'.repeat(Math.max(3,...[...text.matchAll(/`+/g)].map(m=>m[0].length+1)));return '\\n\\n'+fence+language+'\\n'+text+'\\n'+fence+'\\n\\n'}
      if(tag==='TABLE'){const rows=[...node.querySelectorAll('tr')].map(row=>[...row.children].filter(cell=>['TH','TD'].includes(cell.tagName)).map(cell=>markdown(cell).trim().replace(/\\n+/g,' ').replace(/\\|/g,'\\\\|')));if(!rows.length)return '';const columns=Math.max(...rows.map(row=>row.length)),line=row=>'| '+Array.from({length:columns},(_,i)=>row[i]||'').join(' | ')+' |';const header=node.querySelector('tr')?.querySelector('th')?rows.shift():[];return '\\n\\n'+[line(header),line(Array(columns).fill('---')),...rows.map(line)].join('\\n')+'\\n\\n'}
      if(tag==='CODE')return '`'+(node.textContent||'')+'`';
      const text=children();
      if(tag==='LI'){const siblings=[...node.parentElement.children].filter(n=>n.tagName==='LI'),bullet=node.parentElement.tagName==='OL'?(Number(node.parentElement.getAttribute('start')||1)+siblings.indexOf(node))+'. ':'- ';return '\\n'+bullet+text.trim().replace(/\\n/g,'\\n  ')+'\\n'}
      if(tag==='STRONG'||tag==='B')return '**'+text+'**';
      if(tag==='EM'||tag==='I')return '*'+text+'*';
      if(tag==='BLOCKQUOTE')return '\\n\\n'+text.trim().split('\\n').map(line=>'> '+line).join('\\n')+'\\n\\n';
      if(/^H[1-6]$/.test(tag))return '\\n\\n'+'#'.repeat(Number(tag[1]))+' '+text.trim()+'\\n\\n';
      if(tag==='HR')return '\\n\\n---\\n\\n';
      if(['P','DIV','SECTION','ARTICLE','UL','OL'].includes(tag))return '\\n\\n'+text+'\\n\\n';
      return text;
    };
    const readReply=node=>{const clean=node?.cloneNode(true);clean?.querySelectorAll('button,svg,script,style').forEach(node=>node.remove());
    // Preserve rendered links before extracting plain text for Planner Markdown.
    // File download controls keep their separate authenticated transfer path.
    clean?.querySelectorAll('a[href]').forEach(link=>{
      if(link.closest('pre,code'))return;
      const raw=link.getAttribute('href')||'';if(!raw||raw.startsWith('#'))return;
      let url;try{url=new URL(raw,location.href)}catch{return}
      if(!['https:','http:','mailto:'].includes(url.protocol)||url.origin===location.origin&&/^\\/backend-api\\/(files|estuary)\\//.test(url.pathname))return;
      const slash=String.fromCharCode(92),label=(link.textContent||url.href).split(slash).join(slash+slash).split('[').join(slash+'[').split(']').join(slash+']');
      const href=url.href.split('<').join('%3C').split('>').join('%3E');
      link.replaceWith(document.createTextNode('['+label+'](<'+href+'>)'));
    });
    // Preserve machine JSON verbatim: rendered Markdown can remove escapes.
    clean?.querySelectorAll('pre').forEach(pre=>{const code=pre.querySelector('code');if(!code)return;const text=code.textContent||'';let data;try{data=JSON.parse(text)}catch{return}if(typeof data.turn!=='string'||!Array.isArray(data.calls))return;
      const marked=clean.textContent.includes('PLANNER_TOOL_REQUEST'),legacy=(code.className||'').includes('language-planner-tools');if(!marked&&!legacy)return;
      const parent=pre.parentElement,others=parent?[...parent.childNodes].filter(n=>n!==pre&&(n.textContent||'').trim()):[];
      const target=parent&&parent!==clean&&others.every(n=>/^(json|planner-tools)$/i.test((n.textContent||'').trim()))?parent:pre;
      const nl=String.fromCharCode(10);target.replaceWith(document.createTextNode(nl+(marked?text:'PLANNER_TOOL_REQUEST'+nl+text+nl+'END_PLANNER_TOOL_REQUEST')+nl));
    });
    const response=(clean?markdown(clean).trim():'').replace(/(PLANNER_TOOL_REQUEST\\s*)(?:json|planner-tools)\\s*(?=[{])/i,'$1');
    return response;};
    const response=readReply(last);
    const currentReplies=attributed?replies.filter(node=>workTurn?node.closest('[data-turn-key]')===workTurn:user?!!(user.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING):node===last):[];
    const messages=currentReplies.map((node,index)=>({id:node.closest('[data-chatgpt-selection-message-id]')?.getAttribute('data-chatgpt-selection-message-id')||node.getAttribute('data-message-id')||node.closest('[data-message-id]')?.getAttribute('data-message-id')||'part:'+index,text:readReply(node)})).filter(message=>message.text);
    const messageNode=last?.closest('[data-chatgpt-selection-message-id]')||last?.querySelector('[data-chatgpt-selection-message-id]');
    const outputScope=workFinal||turn;
    const outputs=outputScope?[...outputScope.querySelectorAll('a[download],a[href^="sandbox:"],a[href*="/backend-api/files/"],a[href*="/backend-api/estuary/content"],button[aria-label^="Download "],button[aria-label="Save image"],[data-file-reference="true"][role="button"][aria-label^="Download "]')].map((node,index)=>{node.dataset.plannerDownloadId ||= (messageNode?.getAttribute('data-chatgpt-selection-message-id')||last?.getAttribute('data-message-id')||turn?.id||crypto.randomUUID())+':'+index;let cardName='';if(node.getAttribute('aria-label')==='Download file'){for(let parent=node.parentElement,depth=0;parent&&depth<6;parent=parent.parentElement,depth++){const preview=[...parent.querySelectorAll('button[aria-label]')].find(n=>/^Open preview of /i.test(n.getAttribute('aria-label')));if(preview){cardName=preview.getAttribute('aria-label').replace(/^Open preview of /i,'');break}}}const name=(node.getAttribute('download')||cardName||node.innerText||node.getAttribute('aria-label')||'Download file').trim();return {key:node.dataset.plannerDownloadId,name:(cardName?name:name.replace(/^Download (?=.+[.][A-Za-z0-9]{1,12}$)/i,'')).slice(0,240)}}):[];
    const replyKey=last?.closest('[data-response-annotation-target]')?.getAttribute('data-response-annotation-target')||messageNode?.getAttribute('data-chatgpt-selection-message-id')||last?.getAttribute('data-message-id')||last?.closest('[data-message-id]')?.getAttribute('data-message-id')||turn?.id||turn?.getAttribute('data-testid')||'';
    const historyCount=document.querySelectorAll('[data-message-author-role="user"],[data-markdown-text-tone="user-message"]').length+replies.length;
    const latestUser=[...document.querySelectorAll('[data-message-author-role="user"],[data-markdown-text-tone="user-message"]')].at(-1);
    const currentFailure=!expected||normalized(latestUser?.textContent).includes(receipt||expected);
    const providerError=currentFailure&&buttons.some(n=>label(n)==='Choose another model'&&(!latestUser||!!(latestUser.compareDocumentPosition(n)&Node.DOCUMENT_POSITION_FOLLOWING)))?'Codex reports that the selected model is unavailable. Open the session and choose an available model.':null;
    return {historyCount,providerError,attributed,messages,credentialRequired,files:outputs,ready:!!box,needsLogin:(!box&&guest)||(!secureForm&&[...document.querySelectorAll('input[type="password"]')].some(n=>window.__plannerSignInCurrent?.(n))),guest,interaction,running,count:replies.length,replyKey,text:response,final:workTurn?!!workFinal&&(!!workTurn.querySelector('[data-talvt-turn-state="complete"]')||(location.pathname.startsWith("/local/")&&!!workFinal.querySelector('[data-final-response="true"]')&&!!workFinal.querySelector(completionSelector))):!!turn?.querySelector(completionSelector),url:location.href};})()
    """ }
    private func snapshot() async throws -> [String: Any] {
        loadViewIfNeeded()
        guard documentCommitted else { return ["ready": false, "needsLogin": false] }
        guard browser.url?.scheme == "https", browser.url?.host == "chatgpt.com" else { return ["ready": false,"needsLogin": true] }
        return try await browser.evaluateJavaScript(snapshotScript) as? [String: Any] ?? [:]
    }
    func setInteractive(_ allowed: Bool) {
        let visible = liveEmbedded || navigationController?.presentingViewController != nil
        browser?.evaluateJavaScript("window.__plannerSetRelayKeyboardSuppressed?.(" + (visible ? "false" : "true") + ")", completionHandler:nil)
        if !allowed && (liveEmbedded || navigationController?.presentingViewController != nil) { return }
        navigationController?.setNavigationBarHidden(liveEmbedded || !allowed, animated: false)
        browser?.evaluateJavaScript("if(document.body)document.body.inert=" + (allowed ? "false" : "true"), completionHandler: { _, _ in })
        if !allowed, let browser {
            // Resign only a responder owned by this hidden browser. endEditing
            // can disturb the visible Planner web view's keyboard session.
            func resignOwnedResponder(_ view: UIView) {
                if view.isFirstResponder { view.resignFirstResponder() }
                for child in view.subviews { resignOwnedResponder(child) }
            }
            resignOwnedResponder(browser)
        }
    }
    func inspectDraft() async throws -> [String: Any] {
        guard browser.url?.host == "chatgpt.com" else { throw NativeError("Load ChatGPT first.") }
        return try await browser.evaluateJavaScript("({text:window.__plannerComposerText(window.__plannerComposer()),manual:window.__plannerHumanDraft===true})") as? [String:Any] ?? [:]
    }
    private func requireCleanDraft(_ message: String) async throws {
        let draft=try await inspectDraft(),text=draft["text"] as? String ?? ""
        if text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty{return}
        let key="chatgpt-project:"+account+":Test"
        let fingerprint=SHA256.hash(data:Data(text.trimmingCharacters(in:.whitespacesAndNewlines).utf8)).map{String(format:"%02x",$0)}.joined()
        let confirmed=UserDefaults.standard.stringArray(forKey:"chatgpt-confirmed-project-drafts:"+account+":Test") ?? []
        guard account == "arin",draft["manual"] as? Bool != true,let value=UserDefaults.standard.string(forKey:key),let project=URL(string:value),(browser.url?.path == project.path || browser.url?.path == "/"),confirmed.contains(fingerprint) else {throw NativeError(message)}
        // ChatGPT may restore an already-submitted prompt on the project home.
        // Only verified completed prompts in this same Test project qualify.
        try await clearDraft(expected:text)
    }
    func clearDraft(expected: String) async throws {
        guard pendingChat == nil, browser.url?.host == "chatgpt.com" else { throw NativeError("Stop the pending request first.") }
        setInteractive(true); defer { setInteractive(false) }
        _ = try await browser.plannerCallAsyncJavaScript("""
        const box=window.__plannerComposer();
        const value=window.__plannerComposerText(box);
        if(!box||value!==expected)throw Error('The ChatGPT draft changed. Read it again before clearing.');
        window.__plannerRelayEditing=true;box.focus({preventScroll:true});try{if(box.tagName==='TEXTAREA'){box.select();document.execCommand('delete');if(box.value)Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,'');}else{document.getSelection().selectAllChildren(box);document.execCommand('delete');const remaining=window.__plannerComposerText(box);if(remaining.trim()){if(remaining!==expected)throw Error('The ChatGPT draft changed. Review it again.');box.replaceChildren();}}
        box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));}finally{window.__plannerRelayEditing=false;box.blur()}window.__plannerHumanDraft=false;await new Promise(r=>setTimeout(r,300));if(window.__plannerComposerText(box).trim())throw Error('Clearing the draft was not confirmed. Open the session to inspect it.');return true;
        """, arguments: ["expected": expected], in: nil, contentWorld: .page)
    }
    private static var blobDownloadCapture: String { #"""
// Capture only a page's public blob/data download anchor, after native confirms
// an explicit response transfer is active. No cookies or private APIs are read.
const captured=new WeakSet();
const capture=anchor=>{
 if(!anchor||captured.has(anchor)||!anchor.hasAttribute('download')&&! /^(blob:|data:)/i.test(anchor.href))return;
 const bridge=window.webkit?.messageHandlers?.plannerResponseFile;if(!bridge)return;captured.add(anchor);
 // Detached anchors do not bubble click events to document, and their blob URL
 // may be revoked immediately after click. Start its local read before yielding.
 const href=anchor.href,local=/^(blob:|data:)/i.test(href)?fetch(href).catch(()=>null):null,name=anchor.download||'download';
 void bridge.postMessage({action:'check'}).then(async state=>{
  if(!state.active){const unused=await local;void unused?.body?.cancel();return}if(!local){await bridge.postMessage({action:'link',href,name,generation:state.generation});return}const response=await local;if(!response)return;const blob=await response.blob();if(!blob.size||blob.size>25*1024*1024)throw Error('Response file exceeds the transfer limit.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob)});
  await bridge.postMessage({action:'file',generation:state.generation,name,mime:blob.type||'application/octet-stream',size:blob.size,data});
 }).catch(()=>{});
};
const anchorClick=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){capture(this);return anchorClick.call(this)};
document.addEventListener('click',event=>capture(event.target.closest?.('a[href]')),true);
"""# }
    fileprivate func captureBlobDownload(_ message:WKScriptMessage,reply:@escaping(Any?,String?)->Void){
        let host=message.frameInfo.securityOrigin.host
        traceDownload("capture-frame",["origin":host,"host":message.frameInfo.request.url?.host ?? "","path":message.frameInfo.request.url?.path ?? ""])
        guard ["chatgpt.com","cdn.platform.openai.com"].contains(host),let body=message.body as? [String:Any] else{reply(nil,"Unsupported download frame.");return}
        guard responseDownloadPending else{reply(["active":false],nil);return}
        if body["action"] as? String == "check"{reply(["active":true,"generation":responseDownloadGeneration?.uuidString ?? ""],nil);return}
        guard body["generation"] as? String == responseDownloadGeneration?.uuidString else{reply(nil,"This file transfer is no longer active.");return}
        if body["action"] as? String == "link",let raw=body["href"] as? String,let url=URL(string:raw),url.scheme=="https",let host=url.host,["chatgpt.com","cdn.platform.openai.com"].contains(host)||host.hasSuffix(".oaiusercontent.com")||host.hasSuffix(".openaiusercontent.com")||host.hasSuffix(".blob.core.windows.net") {
            traceDownload("direct-download",["host":host])
            let generation=responseDownloadGeneration
            browser.startDownload(using:URLRequest(url:url)){[weak self] download in
                guard let self,let generation else{return};self.responseDownloadGenerations[ObjectIdentifier(download)]=generation;download.delegate=self
            }
            reply(["ok":true],nil);return
        }
        guard body["action"] as? String == "file",let name=body["name"] as? String,let raw=body["data"] as? String,raw.utf8.count<=36*1024*1024,let comma=raw.firstIndex(of:","),let bytes=Data(base64Encoded:String(raw[raw.index(after:comma)...])),!bytes.isEmpty,bytes.count<=25*1024*1024 else{reply(nil,"Invalid response file.");return}
        let filename=URL(fileURLWithPath:name).lastPathComponent
        traceDownload("blob-captured",["name":filename,"size":bytes.count])
        downloadResult=["name":filename,"mime":body["mime"] as? String ?? "application/octet-stream","size":bytes.count,"data":raw]
        reply(["ok":true],nil)
    }
    private func traceDownload(_ stage:String,_ details:[String:Any]=[:]) {
        #if DEBUG
        guard ProcessInfo.processInfo.arguments.contains("-UITestSignedRelayDiagnostics") || ProcessInfo.processInfo.arguments.contains("-UITestExportResponse"),let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first else{return}
        let path=folder.appendingPathComponent("RelayDownloadTrace.json")
        var events=(try? Data(contentsOf:path)).flatMap{try? JSONSerialization.jsonObject(with:$0) as? [[String:Any]]} ?? []
        events.append(["stage":stage,"details":details]);if let bytes=try? JSONSerialization.data(withJSONObject:Array(events.suffix(40))){try? bytes.write(to:path,options:.atomic)}
        #endif
    }
    func downloadResponse(key: String, providerURL: String? = nil, expectedReply: String? = nil) async throws -> [String: Any] {
        if let target = canonicalConversation(providerURL) {
            guard let saved = UserDefaults.standard.string(forKey: "chatgpt-project:" + account + ":Test"), let project = URL(string: saved), Self.belongsToProject(target, project: project) else { throw NativeError("The response file must belong to this Test conversation.") }
            if canonicalConversation(browser.url?.absoluteString) != target {
                documentCommitted = false; browser.load(URLRequest(url: target, timeoutInterval: 30))
                for _ in 0..<60 {
                    try await Task.sleep(for: .milliseconds(500))
                    if documentCommitted && !browser.isLoading && canonicalConversation(browser.url?.absoluteString) == target { break }
                }
            }
            guard documentCommitted, canonicalConversation(browser.url?.absoluteString) == target else { throw NativeError("The response conversation did not load. Retry the file transfer.") }
        }
        var state: [String: Any] = [:]
        for _ in 0..<60 {
            _ = try? await browser.evaluateJavaScript("[...document.querySelectorAll('button')].find(n=>(n.getAttribute('aria-label')||n.innerText||'').trim()==='Scroll to bottom')?.click();window.__plannerScrollLatest?.()")
            state = try await snapshot()
            if !(state["files"] as? [[String: Any]] ?? []).isEmpty { break }
            try await Task.sleep(for: .milliseconds(500))
        }
        var resolvedKey = key
        let outputs = state["files"] as? [[String: Any]] ?? []
        // Upgrade a pre-stable-key recovery only when its exact response text
        // matches and this same conversation exposes exactly one attachment.
        if !outputs.contains(where: { $0["key"] as? String == key }), outputs.count == 1, let expectedReply, !expectedReply.isEmpty, state["text"] as? String == expectedReply, let current = outputs.first?["key"] as? String { resolvedKey = current }
        let displayName=outputs.first(where:{$0["key"] as? String == resolvedKey})?["name"] as? String
        guard browser.url?.host == "chatgpt.com" else { throw NativeError("Load the ChatGPT conversation first.") }
        traceDownload("start");downloadResult = nil; downloadFailure = nil
        let downloadErrorScript="[...document.querySelectorAll('[role=alert],[role=status]')].some(n=>n.getClientRects().length&&/Failed to download file\\. Please try again later\\./i.test(n.textContent||''))"
        var downloadErrorVisible=(try? await browser.evaluateJavaScript(downloadErrorScript)) as? Bool ?? false
        let automaticWindows = browser.configuration.preferences.javaScriptCanOpenWindowsAutomatically
        browser.configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        responseDownloadGeneration=UUID();responseDownloadPending = true; defer { responseDownloadGeneration=nil;downloadResult=nil;downloadFailure=nil;responseDownloadPending = false; browser.configuration.preferences.javaScriptCanOpenWindowsAutomatically = automaticWindows; responseDownloadPopups.forEach { $0.stopLoading(); $0.removeFromSuperview() }; responseDownloadPopups.removeAll() }
        setInteractive(true);browser.becomeFirstResponder();defer { setInteractive(false) }
        browser.plannerCallAsyncJavaScript("const node=[...document.querySelectorAll('[data-planner-download-id]')].find(n=>n.dataset.plannerDownloadId===key);if(!node)throw Error('The response file is no longer available.');if(node.tagName==='A'&&!node.hasAttribute('download'))node.setAttribute('download','');node.focus();for(const type of ['pointerdown','pointerup'])node.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,buttons:type==='pointerdown'?1:0,pointerId:1,isPrimary:true,pointerType:'mouse'}));node.click();return true;", arguments: ["key": resolvedKey], in: nil, in: .page) { [weak self] result in
            self?.traceDownload("click-completed",["success":(try? result.get()) as? Bool == true])
        }
        var viewerDownloadClicked = false
        for _ in 0..<120 {
            try await Task.sleep(for: .milliseconds(500))
            if var result = downloadResult {
                // Work resource cards can name an unchanged copy differently
                // from its storage response's original upload filename.
                if let name=displayName,name.count<=240,name.contains("."),!name.contains("\\"),!name.utf8.contains(0),URL(fileURLWithPath:name).lastPathComponent==name {result["name"]=name}
                browser.evaluateJavaScript("[...document.querySelectorAll('button')].find(n=>(n.getAttribute('aria-label')||n.innerText||'').trim()==='Close viewer')?.click()",completionHandler:nil)
                return result
            }
            if let failure = downloadFailure { throw NativeError(failure) }
            let providerFailed=(try? await browser.evaluateJavaScript(downloadErrorScript)) as? Bool ?? false
            if providerFailed && !downloadErrorVisible {throw NativeError("ChatGPT could not download this file. Your reply is retained; retry the file or save the text to continue.")}
            downloadErrorVisible=providerFailed
            if !viewerDownloadClicked {
                viewerDownloadClicked = true
                browser.evaluateJavaScript("const buttons=[...document.querySelectorAll('button')].filter(n=>n.getClientRects().length);const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();const dialog=[...document.querySelectorAll('[role=dialog]')].filter(n=>n.getClientRects().length).at(-1);const close=buttons.find(n=>/^(Close viewer|Close preview|Close file preview)$/i.test(label(n)));const candidates=dialog?[...dialog.querySelectorAll('button')].filter(n=>n.getClientRects().length):close?buttons:[];const download=candidates.find(n=>/^Download(?: .+)?$/i.test(label(n)));if(download){download.click();true}else{false}") { result, _ in
                    if result as? Bool != true { viewerDownloadClicked = false }
                }
            }
        }
        throw NativeError("ChatGPT did not finish this download. Open the session to inspect it.")
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) { if mcpSetupMode,let fresh=freshMCPAuthorization(navigationAction.request){decisionHandler(.cancel);webView.load(fresh);return};if responseDownloadPending{traceDownload("navigation-action",["download":navigationAction.shouldPerformDownload,"scheme":navigationAction.request.url?.scheme ?? ""])};decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow) }
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let attachment = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment") == true
        // ChatGPT's file cards can open an inline PDF/Office resource in a
        // new tab rather than an anchor with download. Capture that main-frame
        // resource while an explicit relay download is pending.
        let mime = navigationResponse.response.mimeType?.lowercased() ?? ""
        if responseDownloadPending{traceDownload("navigation-response",["mime":mime,"main":navigationResponse.isForMainFrame,"status":(navigationResponse.response as? HTTPURLResponse)?.statusCode ?? 0,"host":navigationResponse.response.url?.host ?? "","path":navigationResponse.response.url?.path ?? ""])}
        let inlineFile = responseDownloadPending && navigationResponse.isForMainFrame && !mime.isEmpty && !["text/html", "application/xhtml+xml", "application/json"].contains(mime)
        decisionHandler(attachment || inlineFile || !navigationResponse.canShowMIMEType ? .download : .allow)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { if let generation=responseDownloadGeneration{responseDownloadGenerations[ObjectIdentifier(download)]=generation};traceDownload("became-download");download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { if let generation=responseDownloadGeneration{responseDownloadGenerations[ObjectIdentifier(download)]=generation};traceDownload("became-download");download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        traceDownload("destination",["name":suggestedFilename,"mime":response.mimeType ?? ""])
        do {
            guard response.expectedContentLength <= 25 * 1024 * 1024 else { downloadFailure = "Response file exceeds 25 MB."; completionHandler(nil); return }
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let name = URL(fileURLWithPath: suggestedFilename).lastPathComponent
            let file = folder.appendingPathComponent(name.isEmpty ? "download" : name)
            pendingDownloads[ObjectIdentifier(download)] = file; downloadMimes[ObjectIdentifier(download)] = response.mimeType ?? "application/octet-stream"; completionHandler(file)
        } catch { downloadFailure = "Could not save the response file."; completionHandler(nil) }
    }
    func downloadDidFinish(_ download: WKDownload) {
        let generation=responseDownloadGenerations.removeValue(forKey:ObjectIdentifier(download))
        guard let url = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        guard responseDownloadPending, generation != nil, generation == responseDownloadGeneration else{try? FileManager.default.removeItem(at:url.deletingLastPathComponent());downloadMimes.removeValue(forKey:ObjectIdentifier(download));return}
        documentCommitted = true; webFailure = nil
        do {
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= 25 * 1024 * 1024 else { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()); throw NativeError("Response file exceeds 25 MB.") }
            let data = try Data(contentsOf: url)
            defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
            guard data.count <= 25 * 1024 * 1024 else { throw NativeError("Response file exceeds 25 MB.") }
            let mime = downloadMimes.removeValue(forKey: ObjectIdentifier(download)) ?? "application/octet-stream"
            downloadResult = ["name": url.lastPathComponent,"size": data.count,"mime": mime,"data": "data:" + mime + ";base64," + data.base64EncodedString()]
        } catch { downloadFailure = error.localizedDescription }
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { if let url = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }; downloadMimes.removeValue(forKey: ObjectIdentifier(download)); if responseDownloadGenerations.removeValue(forKey:ObjectIdentifier(download)) == responseDownloadGeneration && responseDownloadPending {downloadFailure = error.localizedDescription} }
    private func traceRelay(_ stage: String) {
        #if DEBUG
        guard ProcessInfo.processInfo.arguments.contains("-UITestSignedRelayDiagnostics"), let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first else{return}
        let values:[String:Any] = ["stage":stage,"time":Date().timeIntervalSince1970]
        if let data=try? JSONSerialization.data(withJSONObject:values){try? data.write(to:folder.appendingPathComponent("RelaySendStage.json"),options:.atomic)}
        #endif
    }
    func resume(chatId:String,turnId:String,providerURL:String?) async throws -> [String:Any] {
        guard pendingChat == nil || pendingChat == chatId else {throw NativeError("Another reply is already active.")}
        guard let target=canonicalConversation(providerURL) ?? canonicalConversation(UserDefaults.standard.string(forKey:"chatgpt-conversation:"+account+":"+chatId)) else {throw NativeError("The existing conversation link must be recovered first.")}
        if !target.path.hasPrefix("/local/"){guard let saved=UserDefaults.standard.string(forKey:"chatgpt-project:"+account+":Test"),let project=URL(string:saved),Self.belongsToProject(target,project:project) else {throw NativeError("The existing conversation link must be recovered in ChatGPT first.")}}
        let ticket=UserDefaults.standard.dictionary(forKey:"chatgpt-relay-request:"+account+":"+chatId)
        if let previous=ticket?["turnId"] as? String,previous != turnId {throw NativeError("This device has a different request receipt. Review the existing session.")}
        let receipt=ticket?["receipt"] as? String ?? "Planner relay response ID: "+turnId
        if canonicalConversation(browser.url?.absoluteString) != target {documentCommitted=false;browser.load(URLRequest(url:target,timeoutInterval:30))}
        var verified=false
        for _ in 0..<60 {
            try await Task.sleep(for:.milliseconds(500))
            guard documentCommitted,!browser.isLoading,canonicalConversation(browser.url?.absoluteString)==target else {continue}
            _ = try await browser.plannerCallAsyncJavaScript("window.__plannerPendingPrompt=receipt;return true",arguments:["receipt":receipt],in:nil,contentWorld:.page)
            let state=try await snapshot()
            if state["attributed"] as? Bool == true,(state["count"] as? Int ?? 0)>0 {verified=true;break}
            if state["needsLogin"] as? Bool == true {break}
        }
        guard verified else {throw NativeError("The existing request could not be verified in this conversation. No message was resent.")}
        pendingChat=chatId;loadedChat=chatId;pendingURL=target.path;baseline = -1;baselineReplyKey="";baselineReplyText="";lastText="";sawRunning=false;changedAt=Date();startedAt=Date()
        return ["url":target.absoluteString]
    }
    func send(text: String, chatId: String, files: [[String: Any]] = [], providerURL: String? = nil, workMode: Bool = false, codexCloud: Bool = false, context: String = "", turnId:String? = nil, conversationTitle:String? = nil,direct:Bool = false) async throws {
        guard pendingChat == nil else { throw NativeError("A ChatGPT reply is still pending. Open the session before retrying.") }
        let key = "chatgpt-conversation:" + account + ":" + chatId
        // Keep the same provider conversation across failures and app restarts.
        let stored = canonicalConversation(providerURL) ?? canonicalConversation(UserDefaults.standard.string(forKey: key))
        let startedKey = "chatgpt-conversation-started:" + account + ":" + chatId
        guard stored != nil || !UserDefaults.standard.bool(forKey: startedKey) else {
            throw NativeError("The existing ChatGPT conversation link is not available yet. Open the session to recover it; no replacement conversation was created.")
        }
        let receipt = direct ? text : "[Planner relay receipt: " + UUID().uuidString + "]"
        let title=(conversationTitle ?? "Main Chat").replacingOccurrences(of:"\n",with:" ").trimmingCharacters(in:.whitespacesAndNewlines)
        let text = direct ? text : (codexCloud && stored == nil ? String(title.prefix(120)) + "\n\n" : "") + receipt + "\n\n" + text
        if codexCloud,let stored,!stored.path.hasPrefix("/local/"){throw NativeError("Flow requires a dedicated Codex Cloud conversation, not ChatGPT Work. No message was sent.")}
        traceRelay("project-start"); let project:URL? = codexCloud ? nil : try await ensureRelayProject(); traceRelay("project-ready")
        if let project, let stored, !Self.belongsToProject(stored, project: project) {
            throw NativeError("This linked ChatGPT conversation is outside Test. Move it into the Test project in ChatGPT before continuing. No message was sent and no replacement chat was created.")
        }
        let target = stored.flatMap { $0.scheme == "https" && $0.host == "chatgpt.com" && ($0.path.contains("/c/") || $0.path.hasPrefix("/local/")) ? $0 : nil } ?? project ?? URL(string: "https://chatgpt.com/")!
        if stored == nil && browser.url?.absoluteString != target.absoluteString { documentCommitted = false; browser.load(URLRequest(url: target, timeoutInterval: 30)) }
        else if stored != nil && browser.url?.absoluteString != target.absoluteString { documentCommitted = false; browser.load(URLRequest(url: target, timeoutInterval: 30)) }
        else if let loadedChat, loadedChat != chatId {
            let draft = try await inspectDraft()
            guard (draft["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw NativeError("ChatGPT has an unsent draft. Review it in Planner before switching conversations.") }
            let previous = browser!
            previous.stopLoading(); previous.removeFromSuperview()
            browser = WKWebView(frame: .zero, configuration: previous.configuration)
            browser.accessibilityIdentifier = "chatGPTPortalWebView"; browser.navigationDelegate = self; browser.uiDelegate = self
            browser.translatesAutoresizingMaskIntoConstraints = false; browser.allowsBackForwardNavigationGestures = true
            view.addSubview(browser)
            NSLayoutConstraint.activate([browser.topAnchor.constraint(equalTo: status.bottomAnchor, constant: 6),browser.leadingAnchor.constraint(equalTo: view.leadingAnchor),browser.trailingAnchor.constraint(equalTo: view.trailingAnchor),browser.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
            view.layoutIfNeeded(); documentCommitted = false; webFailure = nil
            documentCommitted = false; browser.load(URLRequest(url: target, timeoutInterval: 30))
        }
        loadedChat = chatId
        var state: [String: Any] = [:]
        for _ in 0..<40 {
            try await Task.sleep(for: .milliseconds(500))
            state = try await snapshot()
            let correctPage = stored != nil ? canonicalConversation(browser.url?.absoluteString)?.lastPathComponent == stored?.lastPathComponent : browser.url?.path == target.path
            let historyLoaded = stored == nil || (state["historyCount"] as? Int ?? 0) > 0
            if state["needsLogin"] as? Bool == true || state["interaction"] as? Bool == true || (documentCommitted && correctPage && !browser.isLoading && historyLoaded && state["ready"] as? Bool == true) { break }
        }
        let correctPage = stored != nil ? canonicalConversation(browser.url?.absoluteString)?.lastPathComponent == stored?.lastPathComponent : browser.url?.path == target.path
        guard documentCommitted, correctPage, stored == nil || (state["historyCount"] as? Int ?? 0) > 0 else { throw NativeError("The linked ChatGPT conversation is still loading. Wait and retry; no message was sent.") }
        guard state["interaction"] as? Bool != true else { throw NativeError("A website sign-in is pending. Finish or cancel it in Planner before sending another message.") }
        guard state["ready"] as? Bool == true, state["needsLogin"] as? Bool != true else { throw NativeError("Sign into ChatGPT using Connect ChatGPT, then return to Planner.") }
        guard state["running"] as? Bool != true else { throw NativeError("ChatGPT is already working. Open the session to check it first.") }
        setInteractive(true); defer { setInteractive(false) }
        if codexCloud {
            _ = try await browser.plannerCallAsyncJavaScript(Self.codexCloudScript,arguments:["fresh":stored == nil],in:nil,contentWorld:.page)
            UserDefaults.standard.set(true,forKey:"codex-cloud-verified:"+account+":"+chatId)
            state = try await snapshot()
        }
        if stored == nil && project != nil {
            traceRelay("fresh-chat-start")
            _ = try await browser.plannerCallAsyncJavaScript(#"""
            const visible=n=>n&&n.getClientRects().length;const label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim();
            let buttons=()=>[...document.querySelectorAll('button')].filter(visible);
            const show=buttons().find(n=>/^(Show|Open) sidebar$/i.test(label(n)));show?.click();
            let create=null;for(let i=0;i<50;i++){create=buttons().find(n=>label(n)==='New chat in Test');if(create)break;await new Promise(r=>setTimeout(r,100))}
            if(!create)throw Error('New chat in Test is unavailable. No message was sent outside the project.');create.click();
            await new Promise(r=>setTimeout(r,600));const close=buttons().find(n=>label(n)==='Close sidebar');close?.click();return true;
            """#, arguments: [:], in: nil, contentWorld: .page)
            for _ in 0..<40 {
                try await Task.sleep(for: .milliseconds(500));state = try await snapshot()
                if state["ready"] as? Bool == true && !browser.isLoading { break }
            }
            guard state["ready"] as? Bool == true else { throw NativeError("A fresh Test conversation was not confirmed. No message was sent.") }
            guard browser.url?.path == target.path else { throw NativeError("The fresh Test project composer was not confirmed. No message was sent.") }
            traceRelay("fresh-chat-ready")
            try await requireCleanDraft("ChatGPT has an unsent draft in Test. Review it before creating a new conversation.");setInteractive(true)
        }
        if workMode && stored == nil && project != nil {
            _ = try await browser.plannerCallAsyncJavaScript("const buttons=[...document.querySelectorAll('button')].filter(n=>n.getClientRects().length);const work=buttons.find(n=>(n.getAttribute('aria-label')||n.innerText||'').trim()==='Work');if(work){work.click();await new Promise(r=>setTimeout(r,500));return true}return false;",arguments:[:],in:nil,contentWorld:.page)
        }
        guard files.count <= 4 else { throw NativeError("Attach up to four files.") }
        if !files.isEmpty {
            let draft = try await inspectDraft()
            guard (draft["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw NativeError("ChatGPT has an unsent draft. Review it before adding files.") }
            var total = 0; var fingerprints: [String] = []
            for file in files {
                guard let name = file["name"] as? String, !name.isEmpty, name.count <= 240, let encoded = file["data"] as? String,
                      let part = encoded.split(separator: ",", maxSplits: 1).last, let data = Data(base64Encoded: String(part)), !data.isEmpty, data.count <= 25 * 1024 * 1024, file["size"] as? Int == data.count else { throw NativeError("File is invalid or exceeds 25 MB.") }
                total += data.count; fingerprints.append(name + ":" + SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined())
            }
            let fingerprint = chatId + ":" + fingerprints.joined(separator: "|")
            guard total <= 50 * 1024 * 1024 else { throw NativeError("Attach at most 50 MB per message.") }
            traceRelay("upload-start")
            _ = try await browser.plannerCallAsyncJavaScript("""
            const chooseInput=()=>{
              const inputs=[...document.querySelectorAll('input[type="file"]')].filter(n=>!n.disabled&&(files.length===1||n.multiple));
              const general=n=>!n.accept.trim()||n.accept.trim()==='*/*';
              return inputs.find(n=>n.multiple&&general(n))||inputs.find(general)||inputs.find(n=>files.every(file=>n.accept.split(',').some(raw=>{const accept=raw.trim().toLowerCase();return accept.startsWith('.')?file.name.toLowerCase().endsWith(accept):accept.endsWith('/*')?file.mime.toLowerCase().startsWith(accept.slice(0,-1)):accept===file.mime.toLowerCase()})));
            };
            let input=chooseInput();
            if(!input){const add=[...document.querySelectorAll('button')].find(n=>/^(Add files and more|Attach files|Add photos & files)$/i.test(n.getAttribute('aria-label')||n.innerText||''));add?.click();await new Promise(r=>setTimeout(r,300));input=chooseInput();}
            if(!input)throw Error('ChatGPT file upload is unavailable in this session. Sign in if the website requests it.');
            const sameName=(actual,name)=>{if(actual===name)return true;const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';if(!actual.startsWith(stem)||!actual.endsWith(ext))return false;const suffix=actual.slice(stem.length,ext?-ext.length:undefined).trim();return /^[(][0-9]+[)]$/.test(suffix)};
            const attached=file=>[...document.querySelectorAll('button')].some(n=>n.getClientRects().length&&sameName((n.getAttribute('aria-label')||'').replace(/^Remove /,''),file.name));
            const already=prepared&&files.every(attached);
            const transfer=new DataTransfer();
            for(const item of files){const binary=atob(item.data.slice(item.data.indexOf(',')+1)),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);transfer.items.add(new File([bytes],item.name,{type:item.mime||'application/octet-stream'}));}
            if(!already){input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));}
            for(let attempt=0;attempt<120;attempt++){await new Promise(r=>setTimeout(r,500));const text=document.body.innerText;if(files.every(attached)&&![...document.querySelectorAll('[role=progressbar]')].some(n=>n.getClientRects().length)&&!/upload failed|unsupported file|file type is not supported/i.test(text))return true;}
            throw Error('ChatGPT did not confirm every file. No message was sent. Missing attachments: '+files.filter(file=>!attached(file)).map(file=>file.name).join(', ')+'. Inspect the session for upload errors.');
            """, arguments: ["files": files,"prepared": preparedFileFingerprint == fingerprint], in: nil, contentWorld: .page)
            traceRelay("upload-confirmed"); preparedFileFingerprint = fingerprint
        }
        var clearTestDraft = false
        #if DEBUG
        clearTestDraft = ProcessInfo.processInfo.arguments.contains("-UITestClearRelayDraft")
        #endif
        if let turnId,UUID(uuidString:turnId) != nil {UserDefaults.standard.set(["turnId":turnId,"receipt":receipt,"confirmed":false],forKey:"chatgpt-relay-request:"+account+":"+chatId)}
        traceRelay("submit-start"); browser.becomeFirstResponder()
        let result = try await browser.plannerCallAsyncJavaScript("""
        const inProject=()=>{const id=path=>{const parts=path.split('/');return parts[1]==='g'?(parts[2]?.match(/^g-p-[0-9a-f]{32}(?=-|$)/)?.[0]||parts[2]):null};const parts=location.pathname.split('/');return id(location.pathname)===id(projectPath)&&((parts.length===4&&parts[3]==='project')||(parts.length===5&&parts[3]==='c'&&/^[A-Za-z0-9_-]+$/.test(parts[4])))};
        if(projectPath && !inProject())throw Error('ChatGPT left the Test project. No message was sent.');
        const box=window.__plannerComposer();
        if(!box)throw Error('ChatGPT composer is unavailable.');
        if(box.closest('[inert],[aria-hidden="true"]')||window.__plannerSignInState?.().interaction)throw Error('A website sign-in is pending. Finish or cancel it in Planner before sending another message.');
        if(clearTestDraft&&text==='Reply with exactly: Planner relay works.'&&window.__plannerComposerText(box).trim()===text){
          if(box.tagName==='TEXTAREA')Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,'');else box.textContent='';
          box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));await new Promise(resolve=>setTimeout(resolve,300));
        }
        if(window.__plannerComposerText(box).trim())throw Error('ChatGPT has an unsent draft. Open the session and send or clear it first.');
        window.__plannerRelayEditing=true;box.focus({preventScroll:true});try{
        if(box.tagName==='TEXTAREA'){const inserted=document.execCommand('insertText',false,text);if(!inserted)Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,text);box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));box.dispatchEvent(new Event('change',{bubbles:true}));}
        else {document.execCommand('insertText',false,text);box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));}
        }finally{window.__plannerRelayEditing=false;box.blur()}
        await new Promise(resolve=>setTimeout(resolve,500));
        const draftText=value=>value.split(String.fromCharCode(160)).join(' ').trim();
        if(draftText(window.__plannerComposerText(box))!==draftText(text))throw Error('ChatGPT did not accept the complete draft. Check the session before retrying.');
        let send=null;
        for(let attempt=0;attempt<100;attempt++){
          send=box.closest('form')?.querySelector('button[type="submit"]:not(:disabled)')||[...document.querySelectorAll('button')].find(n=>!n.disabled&&n.getAttribute('aria-disabled')!=='true'&&n.getClientRects().length&&(['send-button','composer-submit-button'].includes(n.dataset.testid)||/^(Send|Send prompt|Send message|Submit)$/i.test(n.getAttribute('aria-label')||n.getAttribute('title')||n.innerText||'')));
          if(send)break;
          if(attempt===10)box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        if(!send)throw Error('ChatGPT Send button is unavailable. Draft retained in the session.');
        if(projectPath && !inProject())throw Error('ChatGPT left the Test project. Draft retained; no message was sent.');
        window.__plannerPendingPrompt=text;window.__plannerLiveBypass=true;try{send.click()}finally{window.__plannerLiveBypass=false}await new Promise(resolve=>setTimeout(resolve,500));
        const working=[...document.querySelectorAll('button')].some(n=>n.getClientRects().length&&/^(Stop|Stop generating|Stop streaming|Pause task|Stop task)$/i.test(n.getAttribute('aria-label')||n.innerText||''));
        if(draftText(window.__plannerComposerText(box))===draftText(text)&&!working)throw Error('ChatGPT did not confirm submission. The draft remains in its session; inspect it before retrying.');
        return true;
        """, arguments: ["text": text, "clearTestDraft": clearTestDraft, "projectPath": project?.deletingLastPathComponent().path ?? ""], in: nil, contentWorld: .page)
        guard result as? Bool == true else { throw NativeError("Message submission was not confirmed.") }
        preparedFileFingerprint = nil
        traceRelay("submit-confirmed"); submittedDraftFingerprint=SHA256.hash(data:Data(text.trimmingCharacters(in:.whitespacesAndNewlines).utf8)).map{String(format:"%02x",$0)}.joined()
        _ = try? await browser.evaluateJavaScript("window.__plannerHumanDraft=false")
        pendingChat = chatId; pendingURL = (target.path.contains("/c/") || target.path.hasPrefix("/local/")) ? target.path : nil; baseline = state["count"] as? Int ?? 0; baselineReplyKey = state["replyKey"] as? String ?? ""; baselineReplyText = state["text"] as? String ?? ""; sawRunning = false; lastText = ""; changedAt = Date(); startedAt = Date()
        UserDefaults.standard.set(true, forKey: startedKey)
        if let turnId,UUID(uuidString:turnId) != nil {UserDefaults.standard.set(["turnId":turnId,"receipt":receipt,"confirmed":true],forKey:"chatgpt-relay-request:"+account+":"+chatId)}
        // Capture the link at submission, rather than waiting for a final reply.
        for _ in 0..<20 {
            if let link = canonicalConversation(browser.url?.absoluteString), project == nil || Self.belongsToProject(link, project: project!) {
                UserDefaults.standard.set(link.absoluteString, forKey: key)
                pendingURL = link.path
                break
            }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
    func prepareWebsiteView(chatId: String, providerURL: String?,forceRestore:Bool=false) throws {
        guard UUID(uuidString: chatId) != nil, pendingChat == nil || pendingChat == chatId else { throw NativeError("Another conversation is still active.") }
        guard let target = canonicalConversation(providerURL) ?? canonicalConversation(conversationLink(chatId: chatId)) else { throw NativeError("This chat has no saved ChatGPT conversation yet.") }
        // Preserve a live external sign-in page. Otherwise restore this exact chat,
        // rather than exposing whichever home screen a background sync left open.
        if forceRestore || ((browser.url?.host == nil || browser.url?.host == "chatgpt.com") && canonicalConversation(browser.url?.absoluteString)?.lastPathComponent != target.lastPathComponent) {
            documentCommitted = false; browser.load(URLRequest(url: target, timeoutInterval: 30))
        }
        loadedChat = chatId
    }
    func conversationLink(chatId: String) -> String? {
        canonicalConversation(UserDefaults.standard.string(forKey: "chatgpt-conversation:" + account + ":" + chatId))?.absoluteString
    }
    // ChatGPT adds a human-readable slug after the stable project identifier.
    // Compare the complete stable ID, never a loose pathname prefix.
    private static func belongsToProject(_ conversation: URL, project: URL) -> Bool {
        func identifier(_ url: URL) -> String? {
            let parts = url.path.split(separator: "/")
            guard parts.count >= 2, parts[0] == "g" else { return nil }
            let value = String(parts[1])
            if let range = value.range(of: "^g-p-[0-9a-f]{32}(?=-|$)", options: .regularExpression) { return String(value[range]) }
            return value
        }
        guard conversation.host == "chatgpt.com", project.host == "chatgpt.com", let expected = identifier(project) else { return false }
        return identifier(conversation) == expected
    }
    private func canonicalConversation(_ value: String?) -> URL? {
        guard let value, let url = URL(string: value), url.scheme == "https", url.host == "chatgpt.com", url.user == nil,
              url.path.range(of: #"^/(?:(?:g/[A-Za-z0-9_-]+/)?c/[A-Za-z0-9_-]+|local/[A-Fa-f0-9-]{36})$"#, options: .regularExpression) != nil,
              url.lastPathComponent != "new" else { return nil }
        return URL(string: "https://chatgpt.com" + url.path)
    }
    func relayStatus(peek: Bool = false) async throws -> [String: Any] {
        if let webFailure { return ["phase": "attention", "ready": false, "needsLogin": false, "message": webFailure] }
        var state = try await snapshot()
        if let error=state["providerError"] as? String {state["phase"]="attention";state["message"]=error;return state}
        if siteSignInMode && siteSignInSurfaceActive {state["interaction"]=true}
        #if DEBUG
        var diagnostic = state; diagnostic.removeValue(forKey: "text"); diagnostic.removeValue(forKey: "url")
        diagnostic["visibility"] = try? await browser.evaluateJavaScript("({state:document.visibilityState,width:innerWidth,height:innerHeight})")
        diagnostic["textLength"] = (state["text"] as? String)?.count ?? 0
        diagnostic["baseline"] = baseline; diagnostic["hasPending"] = pendingChat != nil; diagnostic["committed"] = documentCommitted; diagnostic["loading"] = browser.isLoading
        if let data = try? JSONSerialization.data(withJSONObject: diagnostic), let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first { try? data.write(to: folder.appendingPathComponent("ChatRelayDiagnostics.json"), options: .atomic) }
        #endif
        if peek { state["phase"] = pendingChat == nil ? "idle" : "working"; return state }
        guard let chatId = pendingChat else { state["phase"] = "idle"; return state }
        state["phase"] = "working"
        if let parsed = canonicalConversation(state["url"] as? String) {
            if !parsed.path.hasPrefix("/local/"),let value = UserDefaults.standard.string(forKey: "chatgpt-project:" + account + ":Test"), let project = URL(string: value), !Self.belongsToProject(parsed, project: project) {
                state["phase"] = "attention"; state["text"] = ""; state["message"] = "ChatGPT left the Test project. Move this conversation back into Test before continuing."; return state
            }
            if let expected = pendingURL, URL(fileURLWithPath: expected).lastPathComponent != parsed.lastPathComponent { state["phase"] = "attention"; state["text"] = ""; state["message"] = "ChatGPT changed conversations. Open the session to check before retrying."; return state }
            pendingURL = parsed.path
        }
        let replyKey = state["replyKey"] as? String ?? "", replyText = state["text"] as? String ?? ""
        let newReply = state["attributed"] as? Bool != false && ((state["count"] as? Int ?? 0) > baseline || (!replyKey.isEmpty && !baselineReplyKey.isEmpty && replyKey != baselineReplyKey) || (!replyText.isEmpty && !baselineReplyText.isEmpty && replyText != baselineReplyText))
        if !newReply { state["text"] = ""; state["messages"] = [] }
        if let parsed = canonicalConversation(state["url"] as? String) { let canonical = "https://chatgpt.com" + parsed.path; state["url"] = canonical; UserDefaults.standard.set(canonical, forKey: "chatgpt-conversation:" + account + ":" + chatId) } else { state.removeValue(forKey: "url") }
        if state["interaction"] as? Bool == true { state["phase"]="interaction";state["message"]="Continue in ChatGPT to approve access or sign in securely.";return state }
        sawRunning = sawRunning || state["running"] as? Bool == true
        let text = state["text"] as? String ?? ""
        if text != lastText { lastText = text; changedAt = Date() }
        if (state["guest"] as? Bool == true || canonicalConversation(state["url"] as? String) != nil), newReply, (!text.isEmpty || !(state["files"] as? [[String: Any]] ?? []).isEmpty), state["running"] as? Bool != true, (state["final"] as? Bool == true || (state["guest"] as? Bool == true && sawRunning)), Date().timeIntervalSince(changedAt) >= 3 {
            state["phase"] = "completed"; pendingChat = nil
            _ = try? await browser.evaluateJavaScript("window.__plannerPendingPrompt=\"\"")
            if let fingerprint=submittedDraftFingerprint, let value=UserDefaults.standard.string(forKey:"chatgpt-project:"+account+":Test"), let projectURL=URL(string:value), let current=canonicalConversation(state["url"] as? String), Self.belongsToProject(current, project: projectURL) {
                let key="chatgpt-confirmed-project-drafts:"+account+":Test"
                var values=UserDefaults.standard.stringArray(forKey:key) ?? [];values.removeAll{$0==fingerprint};values.append(fingerprint);UserDefaults.standard.set(Array(values.suffix(20)),forKey:key)
            }
            submittedDraftFingerprint=nil

        } else if Date().timeIntervalSince(startedAt) > 900 { state["phase"] = "attention"; state["message"] = "Reply completion could not be verified. Open ChatGPT before sending again." }
        return state
    }
    // BEGIN_PROJECT_CHAT_LOOKUP
    private static var projectChatLookup: String { #"""
const pause=ms=>new Promise(r=>setTimeout(r,ms));
if(location.origin!=='https://chatgpt.com'||!location.pathname.endsWith('/project'))throw Error('The Test project was not loaded. No conversation was created.');
let main=null;for(let i=0;i<60;i++){main=document.querySelector('main,[role="main"]');if(main&&!main.querySelector('[aria-busy="true"],[role="progressbar"]'))break;await pause(200)}
if(!main)throw Error('ChatGPT did not expose the Test project conversation list.');await pause(1200);
const normalized=t=>t.trim().replace(/\s+/g,' ');
const links=[...main.querySelectorAll('a[href]')].filter(n=>[n.getAttribute('aria-label'),n.getAttribute('title'),n.querySelector('h1,h2,h3,[data-testid="chat-title"],[data-thread-title],.truncate')?.textContent,(n.innerText||n.textContent||'').split('\n')[0]].some(t=>t&&normalized(t)===normalized(title)));
const urls=[...new Set(links.map(n=>{const u=new URL(n.href,location.href);if(u.origin!==location.origin)return null;const projectId=p=>p.split('/')[2]?.match(/^g-p-[0-9a-f]{32}/)?.[0]||p.split('/')[2];if(u.pathname.startsWith('/g/')&&projectId(u.pathname)!==projectId(location.pathname))return null;const id=u.pathname.match(/\/c\/([A-Za-z0-9_-]+)$/)?.[1];return id?location.origin+location.pathname.replace(/\/project$/,'')+'/c/'+id:null}).filter(Boolean))];
if(urls.length>1)throw Error('Several Test conversations have this name. Choose the existing chat before syncing; no duplicate was created.');
return {url:urls[0]||null};
"""# }
    // END_PROJECT_CHAT_LOOKUP
    func findTestConversation(title:String) async throws -> String? {
        guard pendingChat == nil else {throw NativeError("Finish the current reply before syncing chats.")}
        let state=try await snapshot()
        guard state["ready"] as? Bool == true,state["guest"] as? Bool != true,state["running"] as? Bool != true,state["interaction"] as? Bool != true else {throw NativeError("Finish signing in or the current ChatGPT reply before syncing chats.")}
        try await requireCleanDraft("Review the unsent ChatGPT draft before syncing chats.")
        guard let project=try await ensureRelayProject() else {throw NativeError("Sign into ChatGPT to create saved conversations in Test.")}
        if browser.url?.path != project.path{documentCommitted=false;browser.load(URLRequest(url:project,timeoutInterval:30))}
        var ready=false;for _ in 0..<60{if documentCommitted,!browser.isLoading,browser.url?.path == project.path{ready=true;break};try await Task.sleep(for:.milliseconds(500))}
        guard ready else {throw NativeError("The Test project did not load. No conversation was created.")}
        setInteractive(true);defer{setInteractive(false)}
        let result=try await browser.plannerCallAsyncJavaScript(Self.projectChatLookup,arguments:["title":title],in:nil,contentWorld:.page) as? [String:Any]
        guard let raw=result?["url"] as? String,let url=canonicalConversation(raw),Self.belongsToProject(url,project:project) else{return nil}
        return url.absoluteString
    }
    func mirrorConversation(url: String, patch: [String: Any], expected: [String: Any]?) async throws -> [String: Any] {
        guard pendingChat == nil, let target = URL(string: url), target.scheme == "https", target.host == "chatgpt.com", target.query == nil, target.fragment == nil, target.user == nil,
              target.path.range(of: #"^/(?:(?:g/[A-Za-z0-9_-]+/)?c/[A-Za-z0-9_-]+|local/[A-Fa-f0-9-]{36})$"#, options: .regularExpression) != nil else { throw NativeError("Choose an idle, linked ChatGPT conversation.") }
        let deletionKey = "chatgpt-deleted:" + account + ":" + target.path
        if let known = UserDefaults.standard.dictionary(forKey: deletionKey) {
            if patch["deleted"] as? Bool == false { throw NativeError("ChatGPT deletion is permanent. Restore the Planner copy as a separate chat instead.") }
            return known
        }
        let lastKey = "chatgpt-mirror-last:" + account + ":" + target.path
        if let event = try? await browser.plannerCallAsyncJavaScript("return window.__plannerMirrorDeleted?.[path] || null", arguments: ["path": target.path], in: nil, contentWorld: .page) as? [String: Any], event["deleted"] as? Bool == true, var previous = UserDefaults.standard.dictionary(forKey: lastKey) {
            previous["deleted"] = true
            if let title = event["title"] as? String, !title.isEmpty { previous["title"] = title }
            UserDefaults.standard.set(previous, forKey: deletionKey); return previous
        }
        try await requireCleanDraft("ChatGPT has an unsent draft. Review it before syncing conversations.")
        setInteractive(true); defer { setInteractive(false) }
        func loadConversation() async throws {
            if browser.url?.absoluteString != target.absoluteString { documentCommitted=false;browser.load(URLRequest(url: target, timeoutInterval: 30)) }
            for _ in 0..<60 {
                if documentCommitted && canonicalConversation(browser.url?.absoluteString)?.lastPathComponent == target.lastPathComponent && !browser.isLoading, let state=try? await snapshot(), (state["count"] as? Int ?? 0)>0 { return }
                try await Task.sleep(for: .milliseconds(500))
            }
            throw NativeError("The linked ChatGPT conversation did not load. No deletion was inferred.")
        }
        try await loadConversation()
        func operation(_ name: String, title: String? = nil, before: [String: Any]? = nil) async throws -> [String: Any] {
            var arguments: [String: Any] = ["operation": name, "url": url, "title": title ?? "", "expected": (before as Any?) ?? NSNull()]
            if before == nil { arguments["expected"] = NSNull() }
            return try await browser.plannerCallAsyncJavaScript(mirrorScript, arguments: arguments, in: nil, contentWorld: .page) as? [String: Any] ?? [:]
        }
        var state = try await operation("read")
        UserDefaults.standard.set(state, forKey: lastKey)
        if let expected, !NSDictionary(dictionary: state).isEqual(to: expected) { throw NativeError("ChatGPT changed while syncing. Refresh and retry.") }
        if let title = patch["title"] as? String, title != state["title"] as? String {
            guard !title.isEmpty, title.count <= 120 else { throw NativeError("Use a chat title up to 120 characters.") }
            _ = try await operation("rename", title: title, before: state)
            documentCommitted=false;browser.reload();try await loadConversation();state = try await operation("read")
            guard state["title"] as? String == title else {throw NativeError("ChatGPT did not preserve the new title after reloading. The change remains pending.")}
        }
        if patch["deleted"] as? Bool == true {
            _ = try await operation("delete", before: state); state["deleted"] = true
            UserDefaults.standard.set(state, forKey: deletionKey); loadedChat = nil; return state
        }
        if let archived = patch["archived"] as? Bool, archived != state["archived"] as? Bool {
            _ = try await operation(archived ? "archive" : "unarchive", before: state)
            documentCommitted=false;browser.reload();try await loadConversation(); state = try await operation("read")
            guard state["archived"] as? Bool == archived else { throw NativeError("ChatGPT did not confirm archive status.") }
        }
        UserDefaults.standard.set(state, forKey: lastKey)
        return state
    }
    func stopRelay() async throws {
        if let chatId=pendingChat {UserDefaults.standard.removeObject(forKey:"chatgpt-relay-request:"+account+":"+chatId)}
        guard browser.url?.host == "chatgpt.com" else { return }
        _ = try await browser.evaluateJavaScript("[...document.querySelectorAll('button')].find(n=>n.dataset.testid==='stop-button'||/^(Stop|Stop generating|Stop streaming|Stop task)$/i.test(n.getAttribute('aria-label')||''))?.click()")
        pendingChat = nil
    }
    private func configureBrowserNavigation() {
        let back = UIBarButtonItem(image: UIImage(systemName: "chevron.backward"), style: .plain, target: self, action: #selector(browserBack))
        back.accessibilityLabel = "Back in sign-in browser"
        back.accessibilityIdentifier = "chatGPTBrowserBack"
        let home = UIBarButtonItem(image: UIImage(systemName: "house"), style: .plain, target: self, action: #selector(returnToChatGPT))
        home.accessibilityLabel = "Return to ChatGPT"
        home.accessibilityIdentifier = "chatGPTBrowserHome"
        navigationItem.leftBarButtonItems = [UIBarButtonItem(title: "Planner", style: .done, target: self, action: #selector(close)), back]
        navigationItem.rightBarButtonItems = [UIBarButtonItem(title: "Safari", style: .plain, target: self, action: #selector(safari)), UIBarButtonItem(barButtonSystemItem: .refresh, target: self, action: #selector(reload)), home]
    }
    @objc func browserBack() {
        guard pendingChat == nil else { status.text = "A request may still be active. Return to Planner and stop it before navigating."; return }
        documentCommitted = false; webFailure = nil
        if browser.canGoBack { browser.goBack() } else { loadHome() }
    }
    @objc func returnToChatGPT() {
        guard pendingChat == nil else { status.text = "A request may still be active. Return to Planner and stop it before navigating."; return }
        endSiteSignIn(); gmailAccountManagement = false
        loadHome()
    }
    @objc func close() { onClose?() }
    @objc func reload() {
        guard pendingChat == nil else { status.text = "A request may still be active. Return to Planner and stop it before reloading."; return }
        if browser.url == nil || webFailure != nil { loadHome() } else { browser.reload() }
    }
    @objc func safari() { UIApplication.shared.open(URL(string: "https://chatgpt.com/")!) }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        #if DEBUG
        inspectPageForTest()
        #endif
        webFailure = nil; recoveryCount = 0
        if liveEmbedded {renderLiveSurface()}
        setInteractive(navigationController?.presentingViewController != nil)
        status.text = siteSignInMode ? "Opening website sign-in…" : "ChatGPT session · Sign in or approve access, then tap Planner. No credentials are copied to Planner."
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        documentCommitted = false; webFailure = nil
        if liveEmbedded {browser.alpha=0}
        status.text = siteSignInMode ? "Opening website sign-in…" : "Loading ChatGPT…"
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { documentCommitted = true }
    private func failed(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        webFailure = "ChatGPT could not load: " + error.localizedDescription
        status.text = webFailure! + " Tap Reload to retry. Safari uses a separate sign-in session."
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if pendingChat == nil && recoveryCount < 1 { recoveryCount += 1; loadHome() }
        else { webFailure = "ChatGPT's web session stopped. Open the session to check its result before retrying."; status.text = webFailure }
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if responseDownloadPending {
            let popup = WKWebView(frame:CGRect(x:0,y:0,width:1,height:1),configuration:configuration)
            popup.navigationDelegate=self;popup.uiDelegate=self;popup.alpha=0.01;view.addSubview(popup);responseDownloadPopups.append(popup)
            traceDownload("download-popup")
            return popup
        }
        // Preserve the conversation and window.opener during Microsoft/NYU login.
        guard navigationAction.targetFrame == nil, presentedViewController == nil else { return nil }
        let popup = PlannerWebsiteSignInPopup(configuration: configuration)
        popup.loadViewIfNeeded()
        if mcpSetupMode {
            mcpAuthorizationPopup=popup
            popup.onEmbeddedClose = { [weak self,weak popup] in
                popup?.willMove(toParent:nil);popup?.view.removeFromSuperview();popup?.removeFromParent()
                self?.mcpAuthorizationPopup=nil;self?.browser.reload()
            }
            addChild(popup);view.addSubview(popup.view);popup.view.frame=view.bounds;popup.view.autoresizingMask=[.flexibleWidth,.flexibleHeight];popup.didMove(toParent:self)
            return popup.browser
        }
        let navigation = signInNavigationController(root: popup)
        navigation.modalPresentationStyle = .pageSheet
        navigation.sheetPresentationController?.detents = [.large()]
        present(navigation, animated: true)
        return popup.browser
    }
}

// Provider-owned login stays in a separate browser with the supplied opener/session.
// It has no Planner app-control handler and never reads or exports credential fields.
@MainActor private final class PlannerWebsiteSignInPopup: UIViewController, WKNavigationDelegate, WKUIDelegate {
    let browser: WKWebView
    var onEmbeddedClose:(()->Void)?
    init(configuration: WKWebViewConfiguration) {
        browser = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is unavailable") }
    override func viewDidLoad() {
        super.viewDidLoad(); view.backgroundColor = .systemBackground; title = "Website sign-in"
        browser.accessibilityIdentifier = "websiteSignInPopupWebView"
        browser.navigationDelegate = self; browser.uiDelegate = self
        browser.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(browser)
        NSLayoutConstraint.activate([browser.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),browser.leadingAnchor.constraint(equalTo: view.leadingAnchor),browser.trailingAnchor.constraint(equalTo: view.trailingAnchor),browser.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Back", style: .done, target: self, action: #selector(close))
    }
    @objc private func close() { browser.stopLoading();if let onEmbeddedClose {onEmbeddedClose()}else{dismiss(animated:true)} }
    func webViewDidClose(_ webView: WKWebView) { close() }
    func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        if onEmbeddedClose != nil,let fresh=freshMCPAuthorization(navigationAction.request){decisionHandler(.cancel);webView.load(fresh);return};decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { title = webView.url?.host ?? "Website sign-in" }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard navigationAction.targetFrame == nil, presentedViewController == nil else { return nil }
        let popup = PlannerWebsiteSignInPopup(configuration: configuration); popup.loadViewIfNeeded()
        if onEmbeddedClose != nil {
            popup.onEmbeddedClose = { [weak popup] in popup?.willMove(toParent:nil);popup?.view.removeFromSuperview();popup?.removeFromParent() }
            addChild(popup);view.addSubview(popup.view);popup.view.frame=view.bounds;popup.view.autoresizingMask=[.flexibleWidth,.flexibleHeight];popup.didMove(toParent:self);return popup.browser
        }
        let navigation = signInNavigationController(root: popup); navigation.modalPresentationStyle = .pageSheet
        present(navigation, animated: true); return popup.browser
    }
}

private func freshMCPAuthorization(_ request:URLRequest)->URLRequest? {
    guard request.httpMethod == nil || request.httpMethod == "GET",let url=request.url,url.scheme == "https",url.host == AppConfiguration.origin.host,url.path == "/api/mcp/oauth/authorize",var parts=URLComponents(url:url,resolvingAgainstBaseURL:false),!(parts.queryItems ?? []).contains(where:{$0.name == "_flow_setup"}) else{return nil}
    parts.queryItems=(parts.queryItems ?? [])+[URLQueryItem(name:"_flow_setup",value:UUID().uuidString)]
    guard let fresh=parts.url else{return nil};var result=request;result.url=fresh;result.cachePolicy = .reloadIgnoringLocalCacheData;return result
}

private final class PlannerRelayBlobBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: PlannerChatGPTPortal?
    init(owner:PlannerChatGPTPortal){self.owner=owner}
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
        Task { @MainActor in
            guard let owner else{replyHandler(nil,"Download session closed.");return}
            if message.name == "plannerLiveChat" {
                guard owner.liveEmbedded,message.frameInfo.isMainFrame,message.frameInfo.securityOrigin.host == "chatgpt.com",owner.browser.url?.path.hasPrefix("/local/") == true,let body=message.body as? [String:Any] else{replyHandler(false,nil);return}
                if body["action"] as? String == "connections" {owner.onLiveConnect?();replyHandler(true,nil);return}
                replyHandler(false,nil);return
            }
            owner.captureBlobDownload(message,reply:replyHandler)
        }
    }
}
