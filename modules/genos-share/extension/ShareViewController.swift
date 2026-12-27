import UIKit

/// "Genos" in the share sheet of another app. It copies what was shared into the folder it has
/// together with the app and opens the app, where the person chooses a chat or makes a task of it.
/// Nobody is signed in here, and nothing is sent from here.
final class ShareViewController: UIViewController {
    private let spinner = UIActivityIndicatorView(style: .medium)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
        spinner.startAnimating()
        Task { await take() }
    }

    private func take() async {
        guard let kept = await SharedParts.keep(extensionContext?.inputItems ?? []) else {
            return say(Words.failed, symbol: "exclamationmark.circle")
        }
        guard kept else { return say(Words.nothing, symbol: "questionmark.circle") }
        if await openApp() {
            finish()
        } else {
            say(Words.saved, symbol: "checkmark.circle")
        }
    }

    /// iOS gives an extension of this kind no way of its own to open its app. The application is
    /// reached through the views it is behind. Where that ends one day, the share is kept, and
    /// this says so.
    private func openApp() async -> Bool {
        guard let address = Bundle.main.object(forInfoDictionaryKey: "GenosShareOpens") as? String,
            let url = URL(string: address)
        else { return false }
        var responder: UIResponder? = self
        while let one = responder {
            if let application = one as? UIApplication { return await application.open(url) }
            responder = one.next
        }
        return false
    }

    private func finish() {
        extensionContext?.completeRequest(returningItems: nil)
    }

    /// Only when the app did not come up.
    private func say(_ words: String, symbol: String) {
        spinner.removeFromSuperview()
        let picture = UIImageView(
            image: UIImage(
                systemName: symbol,
                withConfiguration: UIImage.SymbolConfiguration(textStyle: .largeTitle)))
        picture.tintColor = .secondaryLabel
        picture.adjustsImageSizeForAccessibilityContentSizeCategory = true
        let label = UILabel()
        label.text = words
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        label.textAlignment = .center
        var look = UIButton.Configuration.filled()
        look.title = Words.done
        look.buttonSize = .large
        look.cornerStyle = .capsule
        // The accent of the app, as in `src/theme/colors.ts`.
        look.baseBackgroundColor = UIColor(
            red: 0x7c / 255, green: 0x3a / 255, blue: 0xed / 255, alpha: 1)
        look.baseForegroundColor = .white
        let button = UIButton(
            configuration: look, primaryAction: UIAction { [weak self] _ in self?.finish() })
        let column = UIStackView(arrangedSubviews: [picture, label, button])
        column.axis = .vertical
        column.alignment = .center
        column.spacing = 16
        column.setCustomSpacing(24, after: label)
        column.translatesAutoresizingMaskIntoConstraints = false
        // With the largest text it may be higher than the sheet.
        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(column)
        view.addSubview(scroll)
        let room = scroll.contentLayoutGuide
        let seen = scroll.frameLayoutGuide
        let middle = column.centerYAnchor.constraint(equalTo: seen.centerYAnchor)
        middle.priority = .defaultLow
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            column.topAnchor.constraint(greaterThanOrEqualTo: room.topAnchor, constant: 24),
            column.bottomAnchor.constraint(lessThanOrEqualTo: room.bottomAnchor, constant: -24),
            column.leadingAnchor.constraint(equalTo: room.leadingAnchor, constant: 24),
            column.trailingAnchor.constraint(equalTo: room.trailingAnchor, constant: -24),
            room.widthAnchor.constraint(equalTo: seen.widthAnchor),
            room.heightAnchor.constraint(greaterThanOrEqualTo: seen.heightAnchor),
            middle,
        ])
        UIAccessibility.post(notification: .screenChanged, argument: label)
    }
}

/// In the first of the person's languages that is here.
private enum Words {
    private static let all: [String: [String]] = [
        "en": [
            "Saved. Open Genos to finish.",
            "Genos can’t take this kind of item.",
            "Couldn’t keep it. The iPhone may be out of space.",
            "Done",
        ],
        "ja": [
            "保存しました。Genosを開いて続けてください。",
            "この種類の項目はGenosに共有できません。",
            "保存できませんでした。iPhoneの空き容量が不足している可能性があります。",
            "完了",
        ],
        "es": [
            "Guardado. Abre Genos para terminar.",
            "Genos no admite este tipo de elemento.",
            "No se pudo guardar. Puede que el iPhone no tenga espacio.",
            "Listo",
        ],
        "fr": [
            "Enregistré. Ouvrez Genos pour terminer.",
            "Genos ne peut pas recevoir ce type d’élément.",
            "Impossible de l’enregistrer. L’iPhone manque peut-être d’espace.",
            "Terminé",
        ],
        "zh": [
            "已保存。请打开 Genos 完成。",
            "Genos 不支持此类内容。",
            "无法保存。iPhone 可能空间不足。",
            "完成",
        ],
        "hi": [
            "सेव हो गया। पूरा करने के लिए Genos खोलें।",
            "Genos इस तरह की चीज़ नहीं ले सकता।",
            "रखा नहीं जा सका। हो सकता है iPhone में जगह न हो।",
            "हो गया",
        ],
        "ar": [
            "تم الحفظ. افتح Genos للإكمال.",
            "لا يقبل Genos هذا النوع من العناصر.",
            "تعذّر الحفظ. ربما نفدت مساحة التخزين على الـ iPhone.",
            "تم",
        ],
    ]
    private static let mine: [String] = {
        let languages = Locale.preferredLanguages.map { String($0.prefix(2)) }
        return languages.lazy.compactMap { all[$0] }.first ?? all["en"]!
    }()

    static var saved: String { mine[0] }
    static var nothing: String { mine[1] }
    static var failed: String { mine[2] }
    static var done: String { mine[3] }
}
