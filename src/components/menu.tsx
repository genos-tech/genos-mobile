/**
 * The one menu of the app: the system's own, and it opens where it was tapped. For a short list.
 * A long one, or one with pictures of people, is a sheet.
 */
import { requireNativeView } from "expo";
import type { SymbolViewProps } from "expo-symbols";
import {
    type ComponentType,
    type ReactNode,
    type Ref,
    useImperativeHandle,
    useRef,
    useState,
} from "react";
import {
    type ColorValue,
    Platform,
    Pressable,
    type StyleProp,
    StyleSheet,
    View,
    type ViewStyle,
} from "react-native";

import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { useTestPress } from "@/platform/test-press";

export interface MenuItem {
    title: string;
    run: () => void;
    /** A second, smaller line. */
    detail?: string;
    icon?: SymbolViewProps["name"] & string;
    /** Only where the color means something. Otherwise the symbol is as the words. */
    color?: ColorValue;
    /** How much of a symbol with several parts is filled, from 0 to 1. */
    level?: number;
    /** Only in a menu that shows one of several values: the one that is set now. */
    chosen?: boolean;
    /** The first of a group of its own, under a line. */
    apart?: boolean;
    /** Takes something away. It stands last and apart, whatever its place in the list. */
    destructive?: boolean;
}

/** A choice with choices of its own, which open from it. */
export interface MenuSub {
    title: string;
    items: MenuItem[];
    icon?: SymbolViewProps["name"] & string;
    /** The first of a group of its own, under a line. */
    apart?: boolean;
}

export type MenuEntry = MenuItem | MenuSub;

interface NativeItem extends Omit<MenuItem, "run" | "apart"> {
    key: string;
    items?: NativeItem[];
}

interface NativeProps {
    ref: Ref<{ open: () => Promise<boolean> }>;
    name: string;
    value?: string;
    heading?: string;
    disabled?: boolean;
    groups: NativeItem[][];
    onChoose: (event: { nativeEvent: { key: string } }) => void;
    onPressed: (event: { nativeEvent: { pressed: boolean } }) => void;
    accessibilityLabel: string;
    style: StyleProp<ViewStyle>;
}

/**
 * What was chosen is told by its words and not by its place: the choices can change while the menu
 * is open, and another one must not run in place of the one that was tapped.
 */
const withKeys = <Item extends { title: string }>(items: Item[], under = "") =>
    items.map((item, index) => {
        const same = items.slice(0, index).filter(({ title }) => title === item.title).length;
        return { ...item, key: `${under}${item.title}#${same}` };
    });

/** What one choice is to the system, with those that open from it. */
function toNative(item: MenuEntry & { key: string }): NativeItem {
    if ("items" in item) {
        const { apart: _, items, ...sub } = item;
        const under = `${item.key}/`;
        return {
            ...sub,
            items: withKeys(items, under).map(({ run: _, apart: __, ...one }) => one),
        };
    }
    const { run: _, apart: __, ...one } = item;
    return one;
}

/** The one with this key, among the choices and those that open from them. */
const chosenBy = (items: MenuEntry[], key: string): MenuItem | undefined =>
    withKeys(items)
        .flatMap((item) => ("items" in item ? withKeys(item.items, `${item.key}/`) : [item]))
        .find((item) => item.key === key);

const NativeMenu: ComponentType<NativeProps> | null =
    Platform.OS === "ios" ? requireNativeView<NativeProps>("GenosMenu") : null;

export interface MenuHandle {
    /** Opens it without a tap on it, such as from the row it stands in. */
    open: () => void;
}

export function Menu({
    ref,
    label,
    value,
    title,
    items,
    disabled,
    testPress,
    style,
    children,
}: {
    ref?: Ref<MenuHandle>;
    /** What a screen reader calls the button. */
    label: string;
    /** And what is set now. */
    value?: string;
    /** Small, over the choices. Only for what the button itself does not say. */
    title?: string;
    items: MenuEntry[];
    disabled?: boolean;
    /** The simulator job opens it by this name, and fails if it is not open for the picture. */
    testPress?: string;
    style?: StyleProp<ViewStyle>;
    /** What the button looks like, and how while it is held down or its menu is open. */
    children: ReactNode | ((pressed: boolean) => ReactNode);
}) {
    const cancel = useMessages().chat.cancel;
    const [pressed, setPressed] = useState(false);
    const native = useRef<{ open: () => Promise<boolean> }>(null);
    // A list from the bottom has no choices inside a choice: it opens a second list.
    const list = () =>
        choose(
            title ?? label,
            items.map((item) =>
                "items" in item
                    ? { title: item.title, run: () => choose(item.title, item.items, cancel) }
                    : item
            ),
            cancel
        );
    const open = () => {
        // A system that cannot open a menu by itself shows its list from the bottom instead.
        if (!native.current) list();
        else void native.current.open().then((opened) => opened || list(), list);
    };
    useImperativeHandle(ref, () => ({ open }));
    useTestPress(testPress ?? "", testPress ? open : null, () => pressed);
    const shown = typeof children === "function" ? children(pressed) : children;

    // PLACEHOLDER on Android, which gets its own menu with the Android app.
    if (!NativeMenu) {
        return (
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityValue={{ text: value }}
                disabled={disabled}
                onPress={list}
                onPressIn={() => setPressed(true)}
                onPressOut={() => setPressed(false)}
                style={style}
            >
                {shown}
            </Pressable>
        );
    }
    const groups: NativeItem[][] = [[]];
    const last: NativeItem[] = [];
    for (const item of withKeys(items)) {
        if (item.apart) groups.push([]);
        ("destructive" in item && item.destructive ? last : groups.at(-1)!).push(toNative(item));
    }
    return (
        <View style={style} onStartShouldSetResponder={() => true}>
            {/* It takes the tap: a row it stands in must not act on the same one. */}
            {/* The button over it says all of it. */}
            <View accessibilityElementsHidden>{shown}</View>
            <NativeMenu
                ref={native}
                name={label}
                value={value}
                heading={title}
                disabled={disabled}
                groups={[...groups, last].filter((group) => group.length)}
                onChoose={({ nativeEvent }) => chosenBy(items, nativeEvent.key)?.run()}
                onPressed={({ nativeEvent }) => setPressed(nativeEvent.pressed)}
                // For the tests only: the system reads `name` of the button inside.
                accessibilityLabel={label}
                style={StyleSheet.absoluteFill}
            />
        </View>
    );
}
