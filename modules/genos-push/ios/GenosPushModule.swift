import ExpoModulesCore
import Intents

public class GenosPushModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosPush")

        /// Copies of faces that would not be deleted before.
        OnCreate { PushPictures.finishForgetting() }

        /// Whether this build was made with notifications.
        Function("isBuilt") { () -> Bool in PushKey.group != nil }

        /// The key for the server, in base64. Nil when the keychain would not keep one.
        AsyncFunction("key") { () -> String? in PushKey.make()?.base64EncodedString() }

        /// A copy of a person's picture for the notifications about them.
        AsyncFunction("keepFace") { (userId: String, file: URL) in
            PushPictures.keep(userId, from: file)
        }

        /// The pictures notifications have of people: the copies here, and what iOS was told of
        /// who writes. For when the person has left a team.
        AsyncFunction("removeFaces") { () -> Bool in
            INInteraction.deleteAll(completion: nil)
            return PushPictures.forget()
        }

        /// The key, and with it what notifications left on the phone: the copies of faces, and
        /// what iOS was told of who writes.
        AsyncFunction("removeKey") { () -> Bool in
            PushPictures.forget()
            INInteraction.deleteAll(completion: nil)
            return PushKey.remove()
        }
    }
}
