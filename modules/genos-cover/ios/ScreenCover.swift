import ExpoModulesCore

/// Covers the screen while the app is not in front. iOS shows the app's screen in the app switcher,
/// takes a picture of it right after the app has entered the background and keeps that picture on
/// the phone. With this both show the Genos mark on the page color: no chat, note or task.
///
/// It goes up as soon as the app stops being active, because the switcher that is opened from the
/// app itself shows the screen before the app is in the background. So it is also there, behind,
/// while something of the system lies over the app (Control Center, notifications, a permission
/// question), and it is gone as soon as the app is active again. The app's own screens stay as they
/// are under the cover, so the keyboard and the place in a list are there on the way back.
public final class ScreenCover: ExpoAppDelegateSubscriber {
    private var cover: UIWindow?

    public func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        #if targetEnvironment(simulator)
        // For a picture of the cover itself: the CI simulator job cannot open the app switcher.
        let after = UserDefaults.standard.double(forKey: "genosTestCover")
        if after > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + after) { [weak self] in self?.show() }
        }
        #endif
        return true
    }

    public func applicationWillResignActive(_ application: UIApplication) {
        show()
    }

    // The system takes its picture after this one.
    public func applicationDidEnterBackground(_ application: UIApplication) {
        show()
    }

    public func applicationDidBecomeActive(_ application: UIApplication) {
        hide()
    }

    private func show() {
        guard cover == nil,
            let scene = UIApplication.shared.connectedScenes
                .compactMap({ $0 as? UIWindowScene })
                .first(where: { $0.session.role == .windowApplication })
        else { return }
        let window = UIWindow(windowScene: scene)
        // Above the alerts and sheets of the app. The keyboard is the system's and stays above it.
        window.windowLevel = UIWindow.Level(rawValue: 10_000_001)
        window.rootViewController = CoverScreen()
        window.isHidden = false
        // Drawn now: the system takes its picture as soon as this returns.
        window.layoutIfNeeded()
        CATransaction.flush()
        cover = window
        note("shown")
    }

    private func hide() {
        guard let window = cover else { return }
        window.isHidden = true
        cover = nil
        note("gone")
    }

    /// What the CI simulator job reads, to prove that the cover went up and came down.
    private func note(_ state: String) {
        #if targetEnvironment(simulator)
        UserDefaults.standard.set(state, forKey: "genosCover")
        #endif
    }
}

private final class CoverScreen: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        // The page color, as in `src/theme/colors.ts` and on the launch screen.
        view.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x0d / 255, green: 0x0b / 255, blue: 0x11 / 255, alpha: 1)
                : .white
        }
        let mark = UIImageView(image: UIImage(named: "genos-cover-mark"))
        mark.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(mark)
        NSLayoutConstraint.activate([
            mark.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            mark.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }
}
