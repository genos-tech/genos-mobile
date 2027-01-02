import ExpoModulesCore

/// What JavaScript sees of `MenuHost`. `src/components/menu.tsx` is the only user.
public final class MenuModule: Module {
    public func definition() -> ModuleDefinition {
        Name("GenosMenu")

        View(MenuHost.self) {
            Events("onChoose", "onPressed")

            Prop("name") { (view: MenuHost, name: String?) in
                view.button.accessibilityLabel = name
            }

            Prop("value") { (view: MenuHost, value: String?) in
                view.button.accessibilityValue = value
            }

            Prop("disabled") { (view: MenuHost, disabled: Bool?) in
                view.button.isEnabled = !(disabled ?? false)
            }

            Prop("heading") { (view: MenuHost, heading: String?) in
                view.heading = heading ?? ""
            }

            Prop("groups") { (view: MenuHost, groups: [[MenuChoice]]) in
                view.groups = groups
            }

            OnViewDidUpdateProps { (view: MenuHost) in
                view.build()
            }

            AsyncFunction("open") { (view: MenuHost) -> Bool in
                view.open()
            }
        }
    }
}

struct MenuChoice: Record {
    @Field var key: String = ""
    @Field var title: String = ""
    /// A second, smaller line.
    @Field var detail: String?
    /// The name of a symbol of the system.
    @Field var icon: String?
    @Field var color: UIColor?
    /// How much of a symbol with several parts is filled, from 0 to 1.
    @Field var level: Double?
    @Field var chosen: Bool = false
    @Field var destructive: Bool = false
    /// Choices of its own, which open from it.
    @Field var items: [MenuLeaf] = []
}

/// A choice inside another one. It has nothing inside itself.
struct MenuLeaf: Record {
    @Field var key: String = ""
    @Field var title: String = ""
    @Field var icon: String?
    @Field var destructive: Bool = false
}
