import ExpoModulesCore

/// What JavaScript sees of `PasskeyRequest`. `src/platform/passkey.ts` is the only user.
public final class PasskeyModule: Module {
    /// Touched on the main queue only. It also keeps the request alive while the sheet is open.
    private var current: PasskeyRequest?

    public func definition() -> ModuleDefinition {
        Name("GenosPasskey")

        /// The website this build may use the passkeys of. Nil in a build that cannot be signed
        /// for it: iOS then refuses every request.
        Function("site") { () -> String? in
            Bundle.main.object(forInfoDictionaryKey: "GenosPasskeySite") as? String
        }

        /// Opens the sheet of the system. All bytes are in base64, here and in the answer.
        AsyncFunction("ask") {
            (site: String, challenge: String, allowed: [String], promise: Promise) in
            self.current?.close()
            guard let challenge = Data(base64Encoded: challenge) else {
                promise.resolve(["outcome": "failed", "reason": "challenge"])
                return
            }
            let request = PasskeyRequest { [weak self] request, answer in
                if self?.current === request { self?.current = nil }
                promise.resolve(answer)
            }
            self.current = request
            request.start(
                site: site, challenge: challenge,
                allowed: allowed.compactMap { Data(base64Encoded: $0) })
        }.runOnQueue(.main)

        AsyncFunction("close") { self.current?.close() }.runOnQueue(.main)
    }
}
