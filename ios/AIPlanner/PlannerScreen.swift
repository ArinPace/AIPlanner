import SwiftUI
import SafariServices
import WebKit

@MainActor final class PlannerModel: ObservableObject {
    @Published var darkMode = UserDefaults.standard.bool(forKey: "planner-dark-mode")
    var backgroundColor: UIColor {
        darkMode ? UIColor(red: 23 / 255, green: 25 / 255, blue: 29 / 255, alpha: 1) : .white
    }
    @Published var eventEditorOpen = false
    @Published var loading = true
    @Published var error: String?
    @Published var sharedFile: SharedFile?
    @Published var browser: BrowserDestination?
    var reload: (() -> Void)?
    var resume: (() -> Void)?
}
struct SharedFile: Identifiable { let id = UUID(); let url: URL }
struct BrowserDestination: Identifiable { let id = UUID(); let url: URL }

struct PlannerScreen: View {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var model = PlannerModel()
    var body: some View {
        ZStack {
            Color(uiColor: model.backgroundColor).ignoresSafeArea()
            if model.eventEditorOpen {
                Color(red: 32 / 255, green: 33 / 255, blue: 36 / 255).opacity(0.4).ignoresSafeArea()
            }
            PlannerWebView(model: model)
                .ignoresSafeArea(.container, edges: [.top, .bottom])
            if let error = model.error {
                VStack(spacing: 16) {
                    Image(systemName: "wifi.exclamationmark").font(.largeTitle)
                    Text("Couldn’t open Planner").font(.headline)
                    Text(error).font(.subheadline).multilineTextAlignment(.center)
                    Button("Try again") { model.error = nil; model.reload?() }
                        .buttonStyle(.borderedProminent).accessibilityIdentifier("retryPlanner")
                }.padding(28).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18)).padding()
            } else if model.loading {
                ZStack {
                    (model.darkMode ? Color.black : Color.white).ignoresSafeArea()
                    VStack(spacing: 20) {
                        GeometryReader { geometry in
                            let side = min(geometry.size.width * 0.85, geometry.size.height * 0.65, 520)
                            VStack(spacing: 20) {
                                if model.darkMode {
                                    Image("FlowLoadingPoster").resizable().contrast(1.12).frame(width: side, height: side)
                                } else {
                                    Image("FlowLoadingPoster").resizable().contrast(1.12).colorInvert().frame(width: side, height: side)
                                }
                                Text("Opening your calendar…").font(.system(size: 14)).foregroundStyle(model.darkMode ? Color(white: 0.67) : Color(white: 0.4))
                            }.frame(width: geometry.size.width, height: geometry.size.height)
                        }
                    }
                    FlowLaunchLoading(dark: model.darkMode)
                }.ignoresSafeArea()
            }
        }
        .preferredColorScheme(model.darkMode ? .dark : .light)
        .onChange(of: scenePhase) { _, phase in if phase == .active { model.resume?() } }
        .sheet(item: $model.sharedFile) { item in ShareSheet(url: item.url) }
        .sheet(item: $model.browser) { item in SiteBrowser(url: item.url).ignoresSafeArea() }
    }
}
struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
struct SiteBrowser: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

// Bundle the same fibre renderer as the web loader; startup never waits for a cycle.
private struct FlowLaunchLoading: UIViewRepresentable {
    let dark: Bool
    final class Coordinator: NSObject, WKScriptMessageHandler {
        weak var webView: WKWebView?
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "flowLoaderReady" else { return }
            webView?.alpha = 1
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(context.coordinator, name: "flowLoaderReady")
        let view = WKWebView(frame: .zero, configuration: configuration)
        context.coordinator.webView = view
        // Leave the theme-matched SwiftUI poster visible until the first wave frame.
        view.alpha = 0
        view.isOpaque = false
        view.underPageBackgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.isUserInteractionEnabled = false
        view.overrideUserInterfaceStyle = dark ? .dark : .light
        if let data = NSDataAsset(name: "FlowLoading")?.data,
           let html = String(data: data, encoding: .utf8) {
            view.loadHTMLString(html, baseURL: nil)
        }
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {
        view.overrideUserInterfaceStyle = dark ? .dark : .light
        view.backgroundColor = .clear
    }
}
