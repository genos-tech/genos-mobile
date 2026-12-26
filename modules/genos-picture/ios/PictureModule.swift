import ExpoModulesCore
import WebKit

/// A picture of what a web view shows. `src/platform/page-picture.ts` is the only user.
public final class PictureModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosPicture")

        // `inside`: the tag of a view around the web view. `look` is run in the page before and after
        // the picture is taken, out of reach of the page's own scripts. Both answers are given back,
        // so that a page that changed in between is noticed. Null when there is nothing to picture.
        AsyncFunction("take") { (inside: Int, look: String, promise: Promise) in
            guard let around = self.appContext?.findView(withTag: inside, ofType: UIView.self),
                let web = Self.webView(in: around), web.bounds.width > 0, web.bounds.height > 0
            else {
                promise.resolve(nil)
                return
            }
            let size = web.bounds.size
            Self.ask(web, look) { before in
                guard let before else {
                    promise.resolve(nil)
                    return
                }
                web.takeSnapshot(with: nil) { image, _ in
                    guard let image else {
                        promise.resolve(nil)
                        return
                    }
                    Self.ask(web, look) { after in
                        // Takes longer than a frame.
                        DispatchQueue.global(qos: .utility).async {
                            guard let after, let png = image.pngData() else {
                                promise.resolve(nil)
                                return
                            }
                            let taken: [String: Any] = [
                                "before": before,
                                "after": after,
                                "png": png.base64EncodedString(),
                                "width": Double(size.width),
                                "height": Double(size.height),
                            ]
                            promise.resolve(taken)
                        }
                    }
                }
            }
        }
        .runOnQueue(.main)
    }

    private static func webView(in view: UIView) -> WKWebView? {
        if let web = view as? WKWebView { return web }
        for part in view.subviews {
            if let web = webView(in: part) { return web }
        }
        return nil
    }

    private static func ask(
        _ web: WKWebView, _ look: String, then: @escaping (String?) -> Void
    ) {
        web.callAsyncJavaScript(look, arguments: [:], in: nil, in: .defaultClient) { answer in
            then((try? answer.get()) as? String)
        }
    }
}
