import AudioToolbox
import ExpoModulesCore
import Intents

public class GenosPushModule: Module {
    /// The sound that was tried last.
    private var tried: SystemSoundID = 0

    public func definition() -> ModuleDefinition {
        Name("GenosPush")

        /// Copies of faces that would not be deleted before.
        OnCreate { PushPictures.finishForgetting() }

        /// Whether this build was made with notifications.
        Function("isBuilt") { () -> Bool in PushKey.group != nil }

        /// The sound of notifications the person chose, nil when they never did.
        Function("sound") { () -> String? in PushSound.chosen(in: PushKey.folder) }

        Function("chooseSound") { (id: String) -> Bool in PushSound.choose(id, in: PushKey.folder) }

        /// Plays one of the app's sounds once, as loud as a notification would: not at all while
        /// the phone is silenced. The one tried before stops.
        Function("playSound") { (id: String) in
            if self.tried != 0 { AudioServicesDisposeSystemSoundID(self.tried) }
            self.tried = 0
            guard let file = Bundle.main.url(forResource: id, withExtension: "wav") else { return }
            AudioServicesCreateSystemSoundID(file as CFURL, &self.tried)
            AudioServicesPlaySystemSound(self.tried)
        }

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

        /// The server an answer in a notification goes to, and the words of its button.
        Function("setReply") { (settings: PushReplyDelegate.Settings) in
            guard PushKey.group != nil else { return }
            PushReplyDelegate.set(settings)
        }

        /// The answers the server does not have yet, the earliest first.
        AsyncFunction("replies") { () -> [[String: Any]] in
            (PushReplyDelegate.waiting?.all() ?? []).map { answer in
                var said: [String: Any] = [
                    "id": answer.reply.id, "text": answer.text, "at": answer.at,
                ]
                said["chat"] = answer.reply.chat
                said["thread"] = answer.reply.thread
                said["task"] = answer.reply.task
                said["team"] = answer.team
                return said
            }
        }

        /// The app has it among its own messages now.
        AsyncFunction("takeReply") { (id: String) in
            PushReplyDelegate.done(id)
        }

        /// Once more from here: one of a team that is not open.
        AsyncFunction("sendReply") { (id: String) in
            guard let answer = PushReplyDelegate.waiting?.all().first(where: { $0.reply.id == id })
            else { return }
            Task { await PushReplyDelegate.send(answer, again: true) }
        }

        /// The key, and with it what notifications left on the phone: the copies of faces,
        /// what iOS was told of who writes, and answers that were not sent.
        AsyncFunction("removeKey") { () -> Bool in
            PushPictures.forget()
            INInteraction.deleteAll(completion: nil)
            let forgot = PushReplyDelegate.forget()
            return PushKey.remove() && forgot
        }
    }
}
