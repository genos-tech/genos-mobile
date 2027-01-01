import ExpoModulesCore
import livekit_react_native_webrtc

/// What stands behind a person in a call, for the JavaScript (`src/platform/background.ts`).
public class GenosBackgroundModule: Module {
    private let processor = BackgroundProcessor()

    public func definition() -> ModuleDefinition {
        Name("GenosBackground")

        OnCreate {
            // By the selector: the name Swift would give it is the library's to change.
            _ = (LKRNProcessorProvider.self as AnyObject).perform(
                NSSelectorFromString("addProcessor:forName:"),
                with: self.processor,
                with: "genos-background"
            )
        }

        /// `none`, `blur` or the name of a picture. It counts from the next picture of the camera.
        Function("choose") { (kind: String) in
            self.processor.choose(kind)
        }
    }
}
