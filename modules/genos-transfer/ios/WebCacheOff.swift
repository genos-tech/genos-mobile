import ExpoModulesCore

/// Turns the system's web cache off before JavaScript, and with it the first request, starts.
public final class WebCacheOff: ExpoAppDelegateSubscriber {
    public func application(
        _ application: UIApplication,
        willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        #if targetEnvironment(simulator)
        // Lets the CI simulator job see what it looks for once, before it proves that it is gone.
        if UserDefaults.standard.bool(forKey: "genosTestWebCache") { return true }
        #endif
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        WebCache.turnOff(caches: caches, app: Bundle.main.bundleIdentifier ?? "")
        giveFetchItsOwnConfiguration()
        return true
    }

    /// Expo's `fetch` cannot be told `cache: "no-store"`: it drops the option. It can be given
    /// other settings, and these have no cache at all and no cookies. By name, so that this part
    /// needs no other library to build; `project.test.ts` checks that the name is still there.
    private func giveFetchItsOwnConfiguration() {
        let configuration: @convention(block) () -> URLSessionConfiguration? = {
            let settings = Transfer.configuration()
            // An answer of Genos can be silent for minutes. `src/platform/http.ts` gives every
            // other request a limit of its own.
            settings.timeoutIntervalForRequest = 600
            return settings
        }
        let set = NSSelectorFromString("setCustomURLSessionConfigurationProvider:")
        guard let fetch = NSClassFromString("EXFetchCustomExtension") as? NSObject.Type,
            fetch.responds(to: set)
        else { return }
        fetch.perform(set, with: configuration as AnyObject)
    }
}
