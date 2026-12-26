/** The parts of a page that says what something is and who is in it: a project, a chat. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, type Ref, useRef } from "react";
import { ActivityIndicator, Switch, View } from "react-native";

import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";

import { Avatar } from "./avatar";
import { LineSymbol } from "./line-symbol";
import { Menu, type MenuHandle, type MenuItem } from "./menu";
import { CardRow, type Place } from "./rows";
import { ThemedText } from "./themed-text";

/** The picture of the page's head. */
export const HEAD_PICTURE = 84;
const FACE = 36;
const ICON = 22;
const GAP = 12;

/** What the page is about: its picture, its name, and at most one line about it. */
export function ProfileHead({
    picture,
    name,
    icon,
    line,
}: {
    picture: ReactNode;
    name: string;
    icon?: SymbolViewProps["name"];
    line?: string | null;
}) {
    return (
        <View
            style={{
                alignItems: "center",
                gap: spacing.sm,
                paddingTop: spacing.md,
                paddingHorizontal: spacing.md,
            }}
        >
            {picture}
            <ThemedText
                variant="title3"
                accessibilityRole="header"
                style={{ textAlign: "center" }}
            >
                {name}
            </ThemedText>
            {line ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    {icon ? (
                        <LineSymbol name={icon} size={13} tintColor={colors.textSecondary} />
                    ) : null}
                    <ThemedText variant="secondary" style={{ flexShrink: 1, textAlign: "center" }}>
                        {line}
                    </ThemedText>
                </View>
            ) : null}
        </View>
    );
}

/** One person, with what they are here at the end. */
export function PersonRow({
    place,
    name,
    role,
    detail,
    userId,
    picture,
    menu,
    onPress,
}: {
    place: Place;
    name: string;
    role?: string | null;
    detail?: string | null;
    userId: string;
    picture: string;
    /** What can be changed about them, where their role is. */
    menu?: { label: string; items: MenuItem[]; busy: boolean; testPress?: string } | null;
    /** Opens their page. */
    onPress?: () => void;
}) {
    const large = useLargeText();
    const opener = useRef<MenuHandle>(null);
    return (
        <CardRow
            {...place}
            indent={FACE + GAP}
            label={[name, role, detail].filter(Boolean).join(", ")}
            onPress={onPress}
            // The row is one thing to a screen reader, so the menu in it is an action of the row.
            spoken={
                menu && !menu.busy
                    ? {
                          accessibilityActions: [{ name: "manage", label: menu.label }],
                          onAccessibilityAction: ({ nativeEvent }) => {
                              if (nativeEvent.actionName === "manage") opener.current?.open();
                          },
                      }
                    : undefined
            }
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                paddingVertical: 9,
            }}
        >
            <Avatar name={name} size={FACE} userId={userId} path={picture} />
            <View
                style={{
                    flex: 1,
                    flexDirection: large ? "column" : "row",
                    alignItems: large ? "flex-start" : "center",
                    gap: large ? 0 : spacing.sm,
                }}
            >
                <View style={{ flex: large ? undefined : 1 }}>
                    <ThemedText>{name}</ThemedText>
                    {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
                </View>
                {menu ? (
                    <RoleMenu ref={opener} role={role} {...menu} />
                ) : role ? (
                    <ThemedText variant="secondary">{role}</ThemedText>
                ) : null}
            </View>
        </CardRow>
    );
}

/** The role with the mark of a menu, or that mark alone where there are no roles. */
function RoleMenu({
    ref,
    role,
    label,
    items,
    busy,
    testPress,
}: {
    ref: Ref<MenuHandle>;
    role?: string | null;
    label: string;
    items: MenuItem[];
    busy: boolean;
    testPress?: string;
}) {
    const scale = useIconScale();
    return (
        <Menu
            ref={ref}
            label={label}
            value={role ?? undefined}
            items={items}
            disabled={busy}
            testPress={testPress}
            // As large as a finger, without making the row higher.
            style={{ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, marginVertical: -spacing.xs }}
        >
            {(held) => (
                <View
                    style={{
                        // Its height is its own: with `flex: 1` it was measured without the
                        // words, and at the largest text size the row cut the name off.
                        minHeight: MIN_TOUCH,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 6,
                        opacity: held ? 0.5 : 1,
                    }}
                >
                    {role ? <ThemedText variant="secondary">{role}</ThemedText> : null}
                    {busy ? (
                        <ActivityIndicator color={colors.textSecondary} />
                    ) : (
                        <SymbolView
                            name={role ? "chevron.up.chevron.down" : "ellipsis"}
                            tintColor={role ? colors.textTertiary : colors.textSecondary}
                            size={(role ? 13 : 18) * scale}
                        />
                    )}
                </View>
            )}
        </Menu>
    );
}

/** A fact: its name and what it is. */
export function DetailRow({ place, name, value }: { place: Place; name: string; value: string }) {
    const large = useLargeText();
    return (
        <CardRow
            {...place}
            label={`${name}, ${value}`}
            style={{
                flexDirection: large ? "column" : "row",
                justifyContent: "space-between",
                gap: spacing.sm,
                paddingVertical: 11,
            }}
        >
            <ThemedText>{name}</ThemedText>
            <ThemedText
                variant="secondary"
                style={{ flexShrink: 1, textAlign: large ? "left" : "right" }}
            >
                {value}
            </ThemedText>
        </CardRow>
    );
}

/**
 * Something to do here. It opens a screen when it has `opens`, is a switch when it has `on`, and
 * else happens at once.
 */
export function ActionRow({
    place,
    icon,
    text,
    detail,
    value,
    opens,
    on,
    color = "text",
    busy,
    onPress,
    onSheet,
}: {
    place: Place;
    icon: SymbolViewProps["name"];
    text: string;
    /** A second line below it. */
    detail?: string;
    value?: string;
    opens?: boolean;
    on?: boolean;
    color?: "text" | "accentText" | "danger";
    busy?: boolean;
    /** Left out for a row that only says something. */
    onPress?: () => void;
    onSheet?: boolean;
}) {
    const scale = useIconScale();
    return (
        <CardRow
            {...place}
            onSheet={onSheet}
            indent={ICON * scale + GAP}
            label={[text, value, detail].filter(Boolean).join(", ")}
            busy={busy}
            on={on}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: 52,
                paddingVertical: spacing.sm,
            }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>
                <SymbolView
                    name={icon}
                    tintColor={color === "text" ? colors.textSecondary : colors[color]}
                    size={ICON * scale}
                />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText style={{ color: colors[color] }}>{text}</ThemedText>
                {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
            </View>
            {value ? (
                <ThemedText style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>
                    {value}
                </ThemedText>
            ) : null}
            {busy ? (
                <ActivityIndicator color={colors.textSecondary} />
            ) : on !== undefined ? (
                // The row is what a screen reader finds.
                <Switch
                    accessible={false}
                    value={on}
                    onValueChange={onPress}
                    trackColor={{ true: colors.accent }}
                    // By itself it is at the top of its row.
                    style={{ alignSelf: "center" }}
                />
            ) : opens ? (
                <SymbolView
                    name="chevron.forward"
                    tintColor={colors.textTertiary}
                    size={14 * scale}
                />
            ) : null}
        </CardRow>
    );
}

/** Up to so many people are all shown; of more, the first ones and a row that shows the rest. */
const MANY = 10;
const FIRST = 8;
export const firstOf = <Item,>(list: Item[], all: boolean): Item[] =>
    all || list.length <= MANY ? list : list.slice(0, FIRST);

/** Under the first few people of a longer list. */
export function ShowAllRow({ text, onPress }: { text: string; onPress: () => void }) {
    return (
        <CardRow
            first={false}
            last
            onPress={onPress}
            label={text}
            style={{ minHeight: 52, justifyContent: "center" }}
        >
            <ThemedText style={{ color: colors.accentText }}>{text}</ThemedText>
        </CardRow>
    );
}
