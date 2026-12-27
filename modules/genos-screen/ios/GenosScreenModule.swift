import ExpoModulesCore
import ReplayKit

/// The phone's screen in a call, for the JavaScript (`src/platform/screen-share.ts`). The extension
/// sends the picture (`extension/ScreenHandler.swift`), and the media library takes it.
public class GenosScreenModule: Module {
    private static var handler: String? {
        Bundle.main.object(forInfoDictionaryKey: "RTCScreenSharingExtension") as? String
    }

    public func definition() -> ModuleDefinition {
        Name("GenosScreen")
        Events("onChange")

        OnCreate {
            guard Self.handler != nil else { return }
            DispatchQueue.main.async { [weak self] in
                ScreenSignal.listen(to: [.started, .stopped]) { signal in
                    self?.sendEvent("onChange", ["shared": signal == .started])
                }
            }
        }

        /// Whether this build has the extension (`app.config.ts`).
        Function("isBuilt") { () -> Bool in Self.handler != nil }

        /// The system's own window: only there can a person start it.
        AsyncFunction("choose") { (noCall: String) in
            ScreenSignal.noCall = noCall
            Self.choose()
        }
        .runOnQueue(.main)

        /// `noCall`: it was started with no call open.
        AsyncFunction("stop") { (noCall: Bool) in
            (noCall ? ScreenSignal.refuse : ScreenSignal.end).send()
        }
    }

    private static func choose() {
        MainActor.assumeIsolated {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) else { return }
            // Apple gives a button for this and no other way. It is pressed, and not shown.
            let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
            picker.preferredExtension = handler
            picker.showsMicrophoneButton = false
            picker.isHidden = true
            window.addSubview(picker)
            picker.subviews.compactMap { $0 as? UIButton }.first?
                .sendActions(for: .touchUpInside)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { picker.removeFromSuperview() }
        }
    }
}
