import ExpoModulesCore

/// The calls on iOS's own call screen, for the JavaScript (`src/platform/phone-calls.ts`).
public class GenosRingModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosRing")
        Events("onChange")

        OnCreate {
            DispatchQueue.main.async { [weak self] in
                Ringing.shared.onChange = { state in self?.sendEvent("onChange", state) }
            }
        }

        /// Whether this phone can show a call that way.
        Function("isBuilt") { () -> Bool in Ringing.isBuilt }

        /// What `Ringing.state` says: also what came before anybody listened.
        AsyncFunction("state") { () -> [String: Any] in Ringing.shared.state }
            .runOnQueue(.main)

        /// Somebody is signed in: from now on it rings here. The server it is asked at, and a word.
        AsyncFunction("set") { (settings: Ringing.Settings) in Ringing.shared.set(settings) }
            .runOnQueue(.main)

        /// Apple's address for calls to this phone.
        AsyncFunction("token") { (promise: Promise) in
            Ringing.shared.token { promise.resolve($0) }
        }
        .runOnQueue(.main)

        AsyncFunction("joined") { (id: String) in Ringing.shared.joined(id) }
            .runOnQueue(.main)

        AsyncFunction("left") { (id: String, failed: Bool) in
            Ringing.shared.left(id, failed: failed)
        }
        .runOnQueue(.main)

        AsyncFunction("mute") { (id: String, muted: Bool) in Ringing.shared.mute(id, muted) }
            .runOnQueue(.main)

        AsyncFunction("forget") { () -> Void in Ringing.shared.forget() }
            .runOnQueue(.main)
    }
}
