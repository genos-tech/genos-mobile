import ExpoModulesCore

public class GenosPushModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosPush")

        /// Whether this build was made with notifications.
        Function("isBuilt") { () -> Bool in PushKey.group != nil }

        /// The key for the server, in base64. Nil when the keychain would not keep one.
        AsyncFunction("key") { () -> String? in PushKey.make()?.base64EncodedString() }

        AsyncFunction("removeKey") { () -> Bool in PushKey.remove() }
    }
}
