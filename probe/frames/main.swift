// Probe only, never merged: which frames load in a view limited to app-bound domains.
import UIKit
import WebKit

func report(_ text: String) {
    print("PROBE \(text)")
    fflush(stdout)
}

final class Run: NSObject, WKScriptMessageHandler {
    let name: String
    let view: WKWebView

    init(name: String, appBound: Bool, window: UIWindow, done: @escaping () -> Void) {
        self.name = name
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        if appBound { config.limitsNavigationsToAppBoundDomains = true }
        view = WKWebView(frame: window.bounds, configuration: config)
        super.init()
        config.userContentController.add(self, name: "probe")
        // As react-native-webview does it: a script put in before the page's own.
        view.configuration.userContentController.addUserScript(
            WKUserScript(
                source: "window.fromApp = true; window.webkit.messageHandlers.probe.postMessage('user-script-ran');",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        window.rootViewController!.view.addSubview(view)
        view.load(URLRequest(url: URL(string: "http://listed.test:8765/?view=\(name)")!))
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
            self.view.evaluateJavaScript("window.fromApp === true") { value, error in
                report("\(name) evaluate value=\(String(describing: value)) error=\(error.map { $0.localizedDescription } ?? "none")")
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
            report("\(name) main frame is at \(self.view.url?.absoluteString ?? "nothing")")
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

    func application(_ app: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        self.window = window
        report("app ios=\(UIDevice.current.systemVersion)")
        var plan: [(String, Bool)] = [("warm", false), ("limited", true), ("not-limited", false)]
        func next() {
            guard !plan.isEmpty else { exit(0) }
            let (name, bound) = plan.removeFirst()
            run = Run(name: name, appBound: bound, window: window, done: next)
        }
        next()
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
