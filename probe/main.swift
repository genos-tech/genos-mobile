// A probe, never merged: can a web view that keeps nothing run code that the app hands it, under
// the site's own address and content policy? See MIP-3847.
import CryptoKit
import UIKit
import WebKit

func report(_ text: String) {
    print("PROBE \(text)")
    fflush(stdout)
}

// About as large as the web screens' code is unpacked.
let code = "export default \(9_000_000);\n//" + String(repeating: "abcdefgh", count: 1_125_000)
let codeData = Data(code.utf8)
let codeSha = SHA256.hash(data: codeData).map { String(format: "%02x", $0) }.joined()

final class Run: NSObject, WKScriptMessageHandler {
    let name: String
    let view: WKWebView
    let done: () -> Void
    var finished = false

    init(name: String, appBound: Bool, window: UIWindow, done: @escaping () -> Void) {
        self.name = name
        self.done = done
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if appBound { config.limitsNavigationsToAppBoundDomains = true }
        let controller = config.userContentController
        view = WKWebView(frame: window.bounds, configuration: config)
        super.init()
        controller.add(self, name: "probe")
        window.rootViewController!.view.addSubview(view)
        report("\(name) start appBound=\(appBound)")
        view.load(URLRequest(url: URL(string: "http://localhost:8765/")!))
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { self.ask() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) { self.end("timeout") }
    }

    // Also without the message handler: what the app may still do with this view.
    func ask() {
        view.evaluateJavaScript("'serviceWorker' in navigator") { value, error in
            report("\(self.name) evaluate value=\(String(describing: value)) error=\(error.map { $0.localizedDescription } ?? "none")")
        }
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        let text = message.body as? String ?? ""
        report("\(name) page \(text)")
        if text.contains("\"controlled\"") {
            let start = Date()
            let b64 = codeData.base64EncodedString()
            view.evaluateJavaScript("window.take('\(b64)','\(codeSha)');true;") { _, error in
                report("\(self.name) handed bytes=\(codeData.count) ms=\(Int(Date().timeIntervalSince(start) * 1000)) error=\(error.map { $0.localizedDescription } ?? "none")")
            }
        }
        if text.contains("\"ran\"") || text.contains("\"refused\"") || text.contains("\"end\"")
            || text.contains("\"failed\"")
        {
            end("done")
        }
    }

    func end(_ how: String) {
        if finished { return }
        finished = true
        report("\(name) end \(how)")
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            self.view.removeFromSuperview()
            self.done()
        }
    }
}


// A view like the app's sign-in check: an HTML string under an address, not opted in.
final class Html: NSObject, WKScriptMessageHandler {
    let name: String
    let view: WKWebView
    init(name: String, base: String, appBound: Bool, window: UIWindow, done: @escaping () -> Void) {
        self.name = name
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if appBound { config.limitsNavigationsToAppBoundDomains = true }
        let controller = config.userContentController
        view = WKWebView(frame: window.bounds, configuration: config)
        super.init()
        controller.add(self, name: "probe")
        window.rootViewController!.view.addSubview(view)
        view.loadHTMLString(
            "<script>window.webkit?.messageHandlers?.probe?.postMessage('page-spoke');window.later=()=>window.webkit.messageHandlers.probe.postMessage('injected-ran');</script>",
            baseURL: URL(string: base))
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
            self.view.evaluateJavaScript("window.later();true;") { value, error in
                report("\(name) evaluate value=\(String(describing: value)) error=\(error.map { $0.localizedDescription } ?? "none")")
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
            self.view.removeFromSuperview()
            done()
        }
    }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        report("\(name) \(message.body)")
    }
}

final class Delegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    var run: Run?
    var html: Html?

    func application(_ app: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        self.window = window
        let listed = Bundle.main.object(forInfoDictionaryKey: "WKAppBoundDomains") != nil
        report("app ios=\(UIDevice.current.systemVersion) appBoundDomainsListed=\(listed)")
        var plan: [(String, Bool)] = listed
            ? [("first", true), ("second", true), ("unbound", false)]
            : [("today", false)]
        var pages: [(String, String, Bool)] = [
            ("html-listed-unbound", "https://genosai.dev/check", false),
            ("html-listed-bound", "https://genosai.dev/check", true),
            ("html-unlisted-unbound", "https://example.com/check", false),
            // As the app's bundled page: a text with no address of its own.
            ("html-bundled-bound", "", true),
            ("html-bundled-unbound", "", false),
        ]
        func nextPage() {
            guard !pages.isEmpty else { exit(0) }
            let (name, base, bound) = pages.removeFirst()
            self.html = Html(name: name, base: base, appBound: bound, window: window, done: nextPage)
        }
        func next() {
            guard !plan.isEmpty else { return nextPage() }
            let (name, bound) = plan.removeFirst()
            run = Run(name: name, appBound: bound, window: window, done: next)
        }
        next()
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
