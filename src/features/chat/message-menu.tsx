import { SymbolView, type SymbolViewProps } from "expo-symbols";
import {
    type ReactNode,
    type Ref,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import {
    type HostInstance,
    I18nManager,
    Keyboard,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    useWindowDimensions,
    View,
    type ViewStyle,
} from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { useEmoji } from "@/features/emoji/use-emoji";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { useReducedMotion } from "@/platform/reduced-motion";
import { focusOn } from "@/platform/screen-reader";
import { type Size, useSize } from "@/platform/size";
import { colors, EASE_OUT, MIN_TOUCH, motion, radius, spacing, useLargeText } from "@/theme";
import { nameOf } from "@shared/emoji";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";
import { groupReactions } from "@shared/reactions";

import { setHeld, whereIs } from "./held";
import { MENU_GAP, placeMenu } from "./menu-place";
import { ABOVE_NAME, GROUP_GAP, type Me, MessageRow } from "./message-row";

/** Longer than the menu needs to fade away. */
const GONE_MS = Platform.OS === "ios" ? 700 : 0;

export interface MenuItem {
    title: string;
    icon: SymbolViewProps["name"];
    run: () => void;
    destructive?: boolean;
    /** A line above it. */
    apart?: boolean;
    /** The person is still in the chat afterwards, so the keyboard comes back. */
    stays?: boolean;
}

/** A row that opens choices of its own, in the same card: the first menu stays short. */
export interface MenuGroup {
    id: "keep" | "more";
    title: string;
    icon: SymbolViewProps["name"];
    items: MenuItem[];
    /** What of it is set already, under the title. */
    detail?: string;
    apart?: boolean;
}

export type MenuEntry = MenuItem | MenuGroup;

const card = {
    backgroundColor: colors.raised,
    borderCurve: "continuous",
    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.16)",
} as const;

/** From the edge of the screen to the cards. */
const EDGE = 12;
/** To the lifted message, which must be as wide as its row for its lines to stay as they are. */
const LIFTED_EDGE = 6;

interface MenuProps {
    me: Me;
    times: Times;
    items: MenuEntry[];
    /** The group that is open from the start, for a picture of it. */
    start?: MenuGroup["id"];
    /** Left out where nothing can be changed: then the emoji are not there either. */
    onReact?: (message: Message, emoji: string) => void;
    /** Any other emoji. */
    onMore: (message: Message) => void;
}

/** What can be done with one message, over the chat it is in. */
export function MessageMenu({
    message,
    onClose,
    ...props
}: MenuProps & {
    /** Null while it is closed. */
    message: Message | null;
    onClose: () => void;
}) {
    /** Another sheet can only come up when this one is gone. */
    const next = useRef<(() => void) | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** The system has it on the screen, which can be a while after it was drawn. */
    const [shown, setShown] = useState(false);
    useEffect(() => () => clearTimeout(timer.current), []);
    const runNext = () => {
        clearTimeout(timer.current);
        const run = next.current;
        next.current = null;
        run?.();
    };
    const gone = (then?: () => void) => {
        next.current = then ?? null;
        setShown(false);
        onClose();
        // Only iOS tells when it is gone, and what was chosen must happen in any case.
        if (then) timer.current = setTimeout(runNext, GONE_MS);
    };
    const lifted = useRef<Closes>(null);
    return (
        <Modal
            visible={message !== null}
            transparent
            // The menu moves by itself.
            animationType="none"
            onRequestClose={() => lifted.current?.back()}
            onShow={() => setShown(true)}
            onDismiss={runNext}
        >
            {message ? (
                <Lifted
                    key={message.id}
                    {...props}
                    message={message}
                    shown={shown}
                    ref={lifted}
                    onGone={gone}
                />
            ) : null}
        </Modal>
    );
}

interface Closes {
    close: () => void;
    /** One level: out of a group, or else closed. */
    back: () => void;
}

/** The message comes out of its row, and what belongs to it grows from the message. */
function Lifted({
    message,
    me,
    times,
    items,
    start,
    onReact,
    onMore,
    shown,
    ref,
    onGone,
}: MenuProps & {
    message: Message;
    /** Before that nobody would see it move. */
    shown: boolean;
    ref: Ref<Closes>;
    /** It is back in its row. `then` is what was chosen. */
    onGone: (then?: () => void) => void;
}) {
    const t = useMessages();
    const insets = useSafeAreaInsets();
    const { height: screen, width, fontScale } = useWindowDimensions();
    const still = useReducedMotion();
    const { quick } = useEmoji();
    const large = useLargeText();
    const [row, setRow] = useState<{ top: number | null; joined: boolean } | null>(null);
    const [sizes, setSizes] = useState<{
        above?: number;
        message?: number;
        head?: number;
        below?: number;
    }>({});
    const [cardWidth, setCardWidth] = useState(0);
    /** The group whose choices the card shows now, and how wide it was before. */
    const [opened, setOpened] = useState<{
        id?: MenuGroup["id"];
        wide: number;
        /** The group that was just left, whose row the reader goes back to. */
        left?: MenuGroup["id"];
    }>({ id: start, wide: 0 });
    const group = items.find((one): one is MenuGroup => "items" in one && one.id === opened.id);
    const open = (id?: MenuGroup["id"]) => {
        haptics.selection();
        setOpened({ id, wide: cardWidth, left: id ? undefined : opened.id });
    };
    /** How far it is to the row when it goes back. Null before that. */
    const [leaving, setLeaving] = useState<{ by: number | null } | null>(null);
    const typing = useRef(false);

    const { message: tall, head, below } = sizes;
    const above = onReact ? sizes.above : 0;
    const sized =
        [above, tall, below].every((one) => one !== undefined) &&
        (!row?.joined || head !== undefined);
    /** Where the message begins that has its words where the row has them: here it says who. */
    const topOf = (top: number, joined: boolean) =>
        top - GROUP_GAP - (joined ? (head ?? 0) + (large ? ABOVE_NAME : 0) : 0);
    const rowTop = row && row.top !== null ? topOf(row.top, row.joined) : null;
    const ready = sized && shown;
    const place = placeMenu({
        top: insets.top + spacing.sm,
        bottom: screen - insets.bottom - spacing.sm,
        row: rowTop,
        message: tall ?? 0,
        above: above ?? 0,
        below: below ?? 0,
        scale: fontScale,
    });
    /** The way it came. Kept, as another one would let it all come in again. */
    const [came, setCame] = useState<{ by: number | null } | null>(null);
    if (ready && !came) setCame({ by: rowTop === null ? null : place.toRow(rowTop) });
    const size =
        (part: keyof typeof sizes) =>
        ({ width: wide, height }: Size) => {
            if (part === "below") setCardWidth(wide);
            setSizes((now) => {
                // Choices of a group must not move the message back and forth: it only makes room.
                const next = part === "below" && group ? Math.max(height, now.below ?? 0) : height;
                return now[part] === next ? now : { ...now, [part]: next };
            });
        };
    // Without all three it would lie over the chat unseen.
    const aboveSize = useSize(size("above"));
    const messageSize = useSize(size("message"));
    const headSize = useSize(size("head"));
    const belowSize = useSize(size("below"));

    useLayoutEffect(() => {
        whereIs(message.id, (top, joined) => setRow({ top, joined }));
        // It would cover the menu. What is typed stays, and it comes back afterwards.
        typing.current = Keyboard.isVisible();
        if (typing.current) Keyboard.dismiss();
        return () => setHeld(null);
    }, [message.id]);
    useEffect(() => {
        if (!ready) return;
        setHeld(message.id);
        haptics.caught();
    }, [ready, message.id]);

    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    /** At once, also for a second tap before the next drawing. */
    const left = useRef(false);
    const close = (then?: () => void, stays = !then) => {
        if (left.current) return;
        left.current = true;
        whereIs(message.id, (now, joined) =>
            setLeaving({ by: now === null ? null : place.toRow(topOf(now, joined)) })
        );
        timer.current = setTimeout(() => {
            setHeld(null);
            onGone(then);
            if (stays && typing.current) KeyboardController.setFocusTo("current");
        }, motion.change);
    };
    const back = () => (group ? open() : close());
    useImperativeHandle(ref, () => ({ close: () => close(), back }));

    const by = (leaving ?? came)?.by ?? null;
    /** Between its row and its place. What has no way there, or may not move, fades. */
    const moves = (away: ViewStyle): object | null =>
        ready
            ? {
                  animationName: { [leaving ? "to" : "from"]: away },
                  animationDuration: leaving ? motion.change : motion.move,
                  animationTimingFunction: EASE_OUT,
                  animationFillMode: "both",
              }
            : null;
    const faded = still || by === null;
    const grows = faded
        ? { opacity: 0 }
        : { opacity: 0, transform: [{ translateY: by }, { scale: 0.7 }] };
    const side = I18nManager.isRTL ? "right" : "left";

    const mine = new Set(
        groupReactions(message, me.userId).flatMap((one) => (one.mine ? one.emoji : []))
    );
    return (
        <View
            accessibilityViewIsModal
            onAccessibilityEscape={back}
            pointerEvents={leaving ? "none" : "auto"}
            style={{ flex: 1, opacity: ready ? 1 : 0 }}
        >
            <Animated.View
                pointerEvents="none"
                style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: colors.scrim },
                    moves({ opacity: 0 }),
                ]}
            />
            <ScrollView
                testID="message-menu"
                alwaysBounceVertical={false}
                showsVerticalScrollIndicator={false}
                // Otherwise, with a keyboard up, the first tap only puts it away.
                keyboardShouldPersistTaps="always"
                contentContainerStyle={{
                    flexGrow: 1,
                    alignItems: "flex-start",
                    gap: MENU_GAP,
                    paddingTop: place.top - (onReact ? MENU_GAP + (above ?? 0) : 0),
                    paddingBottom: insets.bottom + spacing.sm,
                }}
            >
                {/* A tap beside the cards closes the menu. It is in the list, behind the
                    cards: a list takes every touch over it, so nothing under it gets one. */}
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.chat.close}
                    onPress={() => close()}
                    style={StyleSheet.absoluteFill}
                />
                {onReact ? (
                    <Animated.View
                        {...aboveSize}
                        style={[
                            card,
                            {
                                flexDirection: "row",
                                borderRadius: 26,
                                paddingHorizontal: 6,
                                marginHorizontal: EDGE,
                                transformOrigin: `${side} bottom`,
                            },
                            moves(grows),
                        ]}
                    >
                        {quick.map((emoji) => (
                            <Quick
                                key={emoji}
                                label={format(t.chat.react, { emoji: nameOf(emoji) ?? emoji })}
                                selected={mine.has(emoji)}
                                onPress={() => {
                                    if (left.current) return;
                                    onReact(message, emoji);
                                    close();
                                }}
                            >
                                {/* Its button has a fixed size, so it has too. */}
                                <EmojiGlyph value={emoji} size={25} scaled={false} />
                            </Quick>
                        ))}
                        <Quick label={t.emoji.more} onPress={() => close(() => onMore(message))}>
                            <View
                                style={{
                                    width: 34,
                                    height: 34,
                                    borderRadius: radius.full,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    backgroundColor: colors.fill,
                                }}
                            >
                                <SymbolView
                                    name="plus"
                                    weight="semibold"
                                    tintColor={colors.textSecondary}
                                    size={18}
                                />
                            </View>
                        </Quick>
                    </Animated.View>
                ) : null}
                <Animated.View
                    pointerEvents="none"
                    style={[
                        card,
                        {
                            alignSelf: "stretch",
                            height: sized ? place.height : undefined,
                            marginHorizontal: LIFTED_EDGE,
                            borderRadius: 20,
                        },
                        moves(faded ? { opacity: 0 } : { transform: [{ translateY: by }] }),
                    ]}
                >
                    {/* Cut in here: what is cut off has no shadow. */}
                    <View style={{ flexShrink: 1, overflow: "hidden", borderRadius: 20 }}>
                        <View
                            {...messageSize}
                            style={{
                                flexShrink: 0,
                                marginHorizontal: -LIFTED_EDGE,
                                paddingBottom: GROUP_GAP,
                            }}
                        >
                            <MessageRow
                                item={message}
                                me={me}
                                times={times}
                                day={null}
                                isNew={false}
                                offline={false}
                                bare
                                headSize={headSize}
                            />
                        </View>
                    </View>
                </Animated.View>
                <Animated.View
                    accessibilityRole="menu"
                    {...belowSize}
                    style={[
                        card,
                        {
                            minWidth: Math.max(266, group ? opened.wide : 0),
                            // A long line wraps in it and does not make it wider than the screen.
                            maxWidth: width - 2 * EDGE,
                            alignSelf: large ? "stretch" : undefined,
                            marginHorizontal: EDGE,
                            borderRadius: 26,
                            paddingVertical: spacing.sm,
                            transformOrigin: `${side} top`,
                        },
                        moves(grows),
                    ]}
                >
                    <Animated.View
                        key={opened.id ?? "first"}
                        // Not while the card itself grows in.
                        style={
                            group || opened.wide
                                ? {
                                      animationName: { from: { opacity: 0 } },
                                      animationDuration: motion.change,
                                      animationTimingFunction: EASE_OUT,
                                  }
                                : null
                        }
                    >
                        {group ? (
                            <>
                                <Row
                                    title={group.title}
                                    label={`${t.back}, ${group.title}`}
                                    icon="chevron.backward"
                                    run={() => open()}
                                    heading
                                    focus
                                />
                                <Line />
                                {group.items.map((item) => (
                                    <Row
                                        key={item.title}
                                        {...item}
                                        apart={false}
                                        run={() => close(item.run, item.stays)}
                                    />
                                ))}
                            </>
                        ) : (
                            items.map((item) =>
                                "items" in item ? (
                                    <Row
                                        key={item.title}
                                        {...item}
                                        opens
                                        focus={opened.left === item.id}
                                        run={() => open(item.id)}
                                    />
                                ) : (
                                    <Row
                                        key={item.title}
                                        {...item}
                                        run={() => close(item.run, item.stays)}
                                    />
                                )
                            )
                        )}
                    </Animated.View>
                </Animated.View>
            </ScrollView>
        </View>
    );
}

/** One of the row above the menu. */
function Quick({
    label,
    selected,
    onPress,
    children,
}: {
    label: string;
    selected?: boolean;
    onPress: () => void;
    children: ReactNode;
}) {
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={selected === undefined ? undefined : { selected }}
            onPress={onPress}
            style={{
                width: 46,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <View
                style={{
                    width: MIN_TOUCH,
                    height: MIN_TOUCH,
                    borderRadius: radius.full,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: selected ? colors.accentSubtle : undefined,
                }}
            >
                {children}
            </View>
        </Press>
    );
}

function Line() {
    return (
        <View
            style={{
                height: StyleSheet.hairlineWidth,
                marginVertical: 6,
                marginHorizontal: 20,
                backgroundColor: colors.separator,
            }}
        />
    );
}

function Row({
    title,
    label = title,
    detail,
    icon,
    run,
    destructive,
    apart,
    opens,
    heading,
    focus,
}: {
    title: string;
    label?: string;
    detail?: string;
    icon: SymbolViewProps["name"];
    run: () => void;
    destructive?: boolean;
    apart?: boolean;
    /** It shows choices of its own. */
    opens?: boolean;
    /** It says which choices are shown, and leads back. */
    heading?: boolean;
    /** A screen reader starts here: the row it was on has gone. */
    focus?: boolean;
}) {
    const color = destructive ? colors.danger : colors.text;
    const row = useRef<HostInstance>(null);
    useEffect(() => {
        if (focus) focusOn(row.current);
    }, [focus]);
    return (
        <>
            {apart ? <Line /> : null}
            <Pressable
                ref={row}
                accessibilityRole="menuitem"
                accessibilityLabel={detail ? `${label}, ${detail}` : label}
                accessibilityState={opens ? { expanded: false } : undefined}
                onPress={run}
                style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    minHeight: MIN_TOUCH,
                    paddingHorizontal: 20,
                    paddingVertical: spacing.sm,
                    backgroundColor: pressed ? colors.fill : undefined,
                })}
            >
                <LineSymbol
                    name={icon}
                    tintColor={heading ? colors.textSecondary : color}
                    size={21}
                />
                <View style={{ flexShrink: 1, flexGrow: opens ? 1 : 0 }}>
                    <ThemedText variant={heading ? "headline" : undefined} style={{ color }}>
                        {title}
                    </ThemedText>
                    {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
                </View>
                {opens ? (
                    <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={14} />
                ) : null}
            </Pressable>
        </>
    );
}
