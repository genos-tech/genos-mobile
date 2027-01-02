import ExpoModulesCore
import UIKit

/// The system's search field, for the JavaScript (`src/platform/search-field.ts`). At the largest
/// text sizes it has room for five letters and its close button takes a third of the row, so its
/// words stop growing at the first of those sizes, as the bar's own title does.
public class GenosSearchFieldModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosSearchField")

        AsyncFunction("capTextSize") {
            MainActor.assumeIsolated {
                UIApplication.shared.connectedScenes
                    .compactMap { $0 as? UIWindowScene }
                    .flatMap(\.windows)
                    .forEach(Self.cap)
            }
        }
        .runOnQueue(.main)
    }

    @MainActor
    private static func cap(_ view: UIView) {
        // From iOS 26 the field and its close button can stand outside the bar's own view.
        if view is UINavigationBar || view is UISearchBar || view is UISearchTextField {
            view.maximumContentSizeCategory = .accessibilityMedium
        }
        view.subviews.forEach(cap)
    }
}
