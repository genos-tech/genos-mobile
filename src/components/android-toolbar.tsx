/**
 * `Stack.Toolbar` on Android, with the parts the screens use: buttons, menus and their actions,
 * a view and a gap. A menu is a list from the bottom.
 */
// The library's own, not the one `metro.config.js` gives the screens.
import { Stack } from "expo-router/build/layouts/Stack";
import { useNavigation } from "expo-router/build/useNavigation";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import {
    Children,
    Fragment,
    isValidElement,
    type ReactElement,
    type ReactNode,
    useEffect,
} from "react";
import { Pressable, View } from "react-native";

import { useMessages } from "@/i18n";
import { ask, type SheetItem } from "@/platform/android-sheet";
import { colors, MIN_TOUCH, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

interface ItemProps {
    icon?: SymbolViewProps["name"];
    accessibilityLabel?: string;
    title?: string;
    children?: ReactNode;
    onPress?: () => void;
    hidden?: boolean;
    disabled?: boolean;
    selected?: boolean;
    isOn?: boolean;
    destructive?: boolean;
    inline?: boolean;
    variant?: "plain" | "done" | "prominent";
    width?: number;
}
type Item = ReactElement<ItemProps>;

const elements = (children: ReactNode): Item[] =>
    Children.toArray(children).flatMap((child) => {
        if (!isValidElement<ItemProps>(child)) return [];
        return child.type === Fragment ? elements(child.props.children) : [child];
    });

const words = (children: ReactNode): string =>
    Children.toArray(children)
        .filter((child) => typeof child === "string" || typeof child === "number")
        .join("");

/** What a menu holds. A menu in it is more of the same list, or opens its own. */
function choices(children: ReactNode, cancel: string): SheetItem[] {
    return elements(children).flatMap((child): SheetItem[] => {
        const props = child.props;
        if (props.hidden) return [];
        if (child.type === ToolbarMenu) {
            if (props.inline) return choices(props.children, cancel);
            const title = props.title ?? props.accessibilityLabel ?? "";
            const items = choices(props.children, cancel);
            return [{ title, run: () => ask({ kind: "list", title, items, cancel }) }];
        }
        return [
            {
                title: words(props.children),
                run: () => props.onPress?.(),
                checked: props.isOn,
                destructive: props.destructive,
                disabled: props.disabled,
            },
        ];
    });
}

function Face({
    icon,
    label,
    variant,
    disabled,
    selected,
    badge,
}: {
    icon?: SymbolViewProps["name"];
    label: string;
    variant?: ItemProps["variant"];
    disabled?: boolean;
    selected?: boolean;
    badge?: string;
}) {
    const color = disabled ? colors.textTertiary : selected ? colors.accent : colors.accentText;
    return (
        <>
            {icon ? (
                <SymbolView name={icon} size={24} tintColor={color} />
            ) : (
                <ThemedText
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.4}
                    style={{ color, fontWeight: variant && variant !== "plain" ? "600" : "400" }}
                >
                    {label}
                </ThemedText>
            )}
            {badge ? (
                <ThemedText
                    variant="caption"
                    maxFontSizeMultiplier={1.2}
                    style={{ position: "absolute", top: 2, end: 2, color }}
                >
                    {badge}
                </ThemedText>
            ) : null}
        </>
    );
}

const target = {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
} as const;

function ToolbarButton(props: ItemProps) {
    if (props.hidden) return null;
    const badge = elements(props.children).find((child) => child.type === ToolbarBadge);
    const label = words(props.children) || props.accessibilityLabel || "";
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={props.accessibilityLabel ?? label}
            accessibilityState={{ disabled: props.disabled, selected: props.selected }}
            android_ripple={{ color: colors.fill2, borderless: true }}
            disabled={props.disabled}
            onPress={props.onPress}
            style={target}
        >
            <Face {...props} label={label} badge={badge && words(badge.props.children)} />
        </Pressable>
    );
}

function ToolbarMenu(props: ItemProps) {
    const cancel = useMessages().chat.cancel;
    if (props.hidden) return null;
    const label = props.accessibilityLabel ?? props.title ?? "";
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            android_ripple={{ color: colors.fill2, borderless: true }}
            disabled={props.disabled}
            onPress={() =>
                ask({
                    kind: "list",
                    title: props.title,
                    items: choices(props.children, cancel),
                    cancel,
                })
            }
            style={target}
        >
            <Face {...props} label={label} />
        </Pressable>
    );
}

// Read by what holds them, never drawn by themselves.
const ToolbarMenuAction: (props: ItemProps) => null = () => null;
const ToolbarBadge: (props: ItemProps) => null = () => null;

const ToolbarView = ({ children, hidden }: ItemProps) => (hidden ? null : <>{children}</>);
const ToolbarSpacer = ({ width = spacing.sm }: ItemProps) => <View style={{ width }} />;

function Bar({ placement, children }: { placement?: "left" | "right"; children: ReactNode }) {
    const side = placement === "left" ? "headerLeft" : "headerRight";
    const navigation = useNavigation();
    // Options stay after what set them is gone, and with them a button that no longer belongs.
    useEffect(() => () => navigation.setOptions({ [side]: undefined }), [navigation, side]);
    const draw = () => (
        <View style={{ flexDirection: "row", alignItems: "center" }}>{children}</View>
    );
    return (
        <Stack.Screen
            options={placement === "left" ? { headerLeft: draw } : { headerRight: draw }}
        />
    );
}

export const ToolbarBar = Object.assign(Bar, {
    Button: ToolbarButton,
    Menu: ToolbarMenu,
    MenuAction: ToolbarMenuAction,
    Badge: ToolbarBadge,
    View: ToolbarView,
    Spacer: ToolbarSpacer,
});
