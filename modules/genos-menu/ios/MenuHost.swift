import ExpoModulesCore
import UIKit

/// An invisible button that lies over a part of a screen and opens the system's menu there.
final class MenuHost: ExpoView {
    let onChoose = EventDispatcher()
    let onPressed = EventDispatcher()

    let button = MenuButton(type: .custom)
    var heading = ""
    var groups: [[MenuChoice]] = []

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        button.showsMenuAsPrimaryAction = true
        // The order that was given, also in a menu that opens upwards: what deletes stays last.
        button.preferredMenuElementOrder = .fixed
        button.onPressed = { [weak self] pressed in
            self?.onPressed(["pressed": pressed])
        }
        addSubview(button)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        button.frame = bounds
    }

    // A color of a symbol is settled when the menu is built.
    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        if traitCollection.hasDifferentColorAppearance(comparedTo: previous) { build() }
    }

    func build() {
        let sections = groups.map { group in
            UIMenu(options: .displayInline, children: group.map(element))
        }
        button.menu = UIMenu(title: heading, children: sections)
    }

    /// Opens the menu as a tap does. False where the system has no way to.
    func open() -> Bool {
        guard #available(iOS 17.4, *), button.isEnabled, window != nil else { return false }
        button.performPrimaryAction()
        return true
    }

    /// A choice, or a menu of its own where it has choices inside.
    private func element(_ choice: MenuChoice) -> UIMenuElement {
        if choice.items.isEmpty { return action(choice) }
        let children: [UIMenuElement] = choice.items.map { leaf in
            UIAction(
                title: leaf.title,
                image: leaf.icon.flatMap { UIImage(systemName: $0) },
                attributes: leaf.destructive ? .destructive : []
            ) { [weak self] _ in
                self?.onChoose(["key": leaf.key])
            }
        }
        return UIMenu(title: choice.title, image: symbol(choice), children: children)
    }

    private func action(_ choice: MenuChoice) -> UIAction {
        UIAction(
            title: choice.title,
            subtitle: choice.detail,
            image: symbol(choice),
            attributes: choice.destructive ? .destructive : [],
            state: choice.chosen ? .on : .off
        ) { [weak self] _ in
            self?.onChoose(["key": choice.key])
        }
    }

    private func symbol(_ choice: MenuChoice) -> UIImage? {
        guard let icon = choice.icon, !icon.isEmpty else { return nil }
        let image = choice.level.flatMap { UIImage(systemName: icon, variableValue: $0) }
            ?? UIImage(systemName: icon)
        // Without this the menu draws every symbol in the color of its words.
        guard let color = choice.color else { return image }
        return image?.withTintColor(
            color.resolvedColor(with: traitCollection), renderingMode: .alwaysOriginal)
    }
}

/// Tells when it is held down, and stays so while its menu is open.
final class MenuButton: UIButton {
    var onPressed: ((Bool) -> Void)?
    private var isOpen = false
    private var told = false

    // On iOS 27 a menu grows out of its button, and out of the whole sheet where the button shows
    // nothing of its own: a sheet of half the height was gone for as long as its menu was open.
    // A small empty view in the middle of the button keeps the sheet, and the menu's place.
    private lazy var source: UIView = {
        let view = UIView()
        view.isUserInteractionEnabled = false
        addSubview(view)
        return view
    }()

    /// Nil where the system's own choice is right: before iOS 27, and on a screen that is no sheet.
    private var preview: UITargetedPreview? {
        guard #available(iOS 27, *), window != nil, isInASheet else { return nil }
        source.frame = bounds.insetBy(
            dx: max(0, bounds.width - 28) / 2, dy: max(0, bounds.height - 22) / 2)
        let parameters = UIPreviewParameters()
        parameters.backgroundColor = .clear
        parameters.shadowPath = UIBezierPath()
        return UITargetedPreview(view: source, parameters: parameters)
    }

    /// Whether the screen it stands on was presented over another one.
    private var isInASheet: Bool {
        let next = sequence(first: self as UIResponder, next: { $0.next })
        let controller = next.lazy.compactMap { $0 as? UIViewController }.first
        return controller?.presentingViewController != nil
    }

    override func contextMenuInteraction(
        _ interaction: UIContextMenuInteraction,
        previewForHighlightingMenuWithConfiguration configuration: UIContextMenuConfiguration
    ) -> UITargetedPreview? {
        preview
            ?? super.contextMenuInteraction(
                interaction, previewForHighlightingMenuWithConfiguration: configuration)
    }

    override func contextMenuInteraction(
        _ interaction: UIContextMenuInteraction,
        previewForDismissingMenuWithConfiguration configuration: UIContextMenuConfiguration
    ) -> UITargetedPreview? {
        preview
            ?? super.contextMenuInteraction(
                interaction, previewForDismissingMenuWithConfiguration: configuration)
    }

    override var isHighlighted: Bool {
        didSet { tell() }
    }

    override func contextMenuInteraction(
        _ interaction: UIContextMenuInteraction,
        willDisplayMenuFor configuration: UIContextMenuConfiguration,
        animator: UIContextMenuInteractionAnimating?
    ) {
        super.contextMenuInteraction(
            interaction, willDisplayMenuFor: configuration, animator: animator)
        isOpen = true
        tell()
    }

    override func contextMenuInteraction(
        _ interaction: UIContextMenuInteraction,
        willEndFor configuration: UIContextMenuConfiguration,
        animator: UIContextMenuInteractionAnimating?
    ) {
        super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
        isOpen = false
        tell()
    }

    private func tell() {
        let pressed = isHighlighted || isOpen
        if pressed != told {
            told = pressed
            onPressed?(pressed)
        }
    }
}
