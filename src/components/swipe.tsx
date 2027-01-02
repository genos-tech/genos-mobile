/**
 * A row that is swiped aside to act on it, as in the system's own lists: a short swipe shows the
 * actions, a long one does the first of them. Every action is also in the menu of the held row
 * and one of the row's actions for a screen reader, because nobody can see that a row moves.
 */
import type { SymbolViewProps } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    type AccessibilityActionEvent,
    I18nManager,
    Pressable,
    StyleSheet,
    useWindowDimensions,
    View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
    Easing,
    interpolate,
    type SharedValue,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ThemedText } from "@/components/themed-text";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing, useLargeText } from "@/theme";

export interface RowAction {
    key: string;
    title: string;
    icon: Extract<SymbolViewProps["name"], string>;
    /** What it means, as everywhere in the app; the words and the symbol say it too. */
    color: "ok" | "warn" | "info" | "accentText" | "textSecondary";
    /** In a menu it stands apart, in red. Not for a swipe. */
    destructive?: boolean;
    run: () => void;
}

const NONE: RowAction[] = [];
/** The width of one action. */
const ACTION = 80;
/** The edge the system's own swipe back starts at. */
const EDGE = 24;
/** Of the row's width: from here the first action runs when the finger lets go. */
const FAR = 0.55;
/** Seconds: where a flick would have gone. */
const TOSS = 0.12;
const SETTLE = { duration: 350, dampingRatio: 1 };
const TAKE = { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1) };

/** Only one row is open at a time. */
let closeOther: (() => void) | null = null;
/** For a list that starts to scroll. */
export const closeSwiped = () => closeOther?.();

/** The same actions for a screen reader, to spread on the row's button. */
export function spokenActions(...actions: Pick<RowAction, "key" | "title" | "run">[]) {
    return {
        accessibilityActions: actions.map(({ key, title }) => ({ name: key, label: title })),
        onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) =>
            actions.find(({ key }) => key === nativeEvent.actionName)?.run(),
    };
}

type Side = 1 | -1;

export function Swipe({
    leading = NONE,
    trailing = NONE,
    testPress,
    children,
}: {
    /** Behind the start of the row; the first is the one of a long swipe. */
    leading?: RowAction[];
    trailing?: RowAction[];
    /** For the pictures of the simulator check: it opens the trailing side, or the only one. */
    testPress?: string;
    children: ReactNode;
}) {
    const window = useWindowDimensions();
    const [width, setWidth] = useState(window.width);
    /** The side that can be seen, 1 for the leading one. */
    const [side, setSide] = useState<Side | null>(null);
    const [open, setOpen] = useState(false);
    /** How far the row is aside: more than 0 shows the leading side, also right to left. */
    const x = useSharedValue(0);
    const start = useSharedValue(0);
    /** The side this swipe is for, until the finger is up. The other one is another swipe. */
    const way = useSharedValue<Side | 0>(0);
    const far = useSharedValue(false);
    const full = useSharedValue(0);
    const direction = I18nManager.isRTL ? -1 : 1;
    const most = leading.length * ACTION;
    const least = -trailing.length * ACTION;

    const settled = useCallback((at: number) => {
        if (at === 0) setSide(null);
    }, []);
    const moveTo = useCallback(
        (at: number, velocity = 0) => {
            "worklet";
            x.set(
                withSpring(at, { ...SETTLE, velocity }, (finished) => {
                    if (finished) scheduleOnRN(settled, at);
                })
            );
        },
        [x, settled]
    );
    const close = useCallback(() => {
        closeOther = null;
        setOpen(false);
        far.set(false);
        full.set(0);
        moveTo(0);
    }, [far, full, moveTo]);

    const own = useRef(close);
    useEffect(() => {
        own.current = close;
    }, [close]);
    /** Stable, so that this row knows whether it is the open one. */
    const [closeThis] = useState(() => () => own.current());
    useEffect(
        () => () => {
            if (closeOther === closeThis) closeOther = null;
        },
        [closeThis]
    );
    const begin = useCallback(
        (next: Side) => {
            if (closeOther !== closeThis) closeOther?.();
            closeOther = closeThis;
            setSide(next);
        },
        [closeThis]
    );
    const end = useCallback(
        (at: number) => {
            setOpen(at !== 0);
            if (at === 0 && closeOther === closeThis) closeOther = null;
        },
        [closeThis]
    );
    const runFirst = useCallback(
        (from: Side) => {
            end(0);
            // The vibration came when the row was far enough.
            (from === 1 ? leading : trailing)[0]?.run();
        },
        [leading, trailing, end]
    );

    const pan = usePanGesture(
        useMemo(
            () => ({
                enabled: most > 0 || least < 0,
                activeOffsetX: [-14, 14] as [number, number],
                failOffsetY: [-12, 12] as [number, number],
                hitSlop: direction === 1 ? { left: -EDGE } : { right: -EDGE },
                onActivate: (event: { translationX: number }) => {
                    "worklet";
                    start.set(x.get());
                    const towards = start.get() || event.translationX * direction;
                    const next: Side = towards > 0 ? 1 : -1;
                    const has = (next === 1 ? most : least) !== 0;
                    way.set(has ? next : 0);
                    if (has) scheduleOnRN(begin, next);
                },
                onUpdate: (event: { translationX: number }) => {
                    "worklet";
                    const at = start.get() + event.translationX * direction;
                    const low = way.get() === -1 ? -width : 0;
                    const high = way.get() === 1 ? width : 0;
                    const now = Math.min(Math.max(at, low), high);
                    x.set(now);
                    const reach = Math.max(width * FAR, (now > 0 ? most : -least) + ACTION / 2);
                    const isFar = Math.abs(now) > reach;
                    if (isFar === far.get()) return;
                    far.set(isFar);
                    full.set(withTiming(isFar ? 1 : 0, TAKE));
                    if (isFar) scheduleOnRN(haptics.caught);
                },
                onDeactivate: (event: { velocityX: number; canceled: boolean }) => {
                    "worklet";
                    if (event.canceled) {
                        // The system took the finger, such as for a call: nobody let go here.
                        full.set(withTiming(0, TAKE));
                        far.set(false);
                        moveTo(0);
                        scheduleOnRN(end, 0);
                        return;
                    }
                    const now = x.get();
                    const speed = event.velocityX * direction;
                    if (far.get()) {
                        far.set(false);
                        moveTo(0, speed);
                        full.set(withTiming(0, TAKE));
                        scheduleOnRN(runFirst, (now > 0 ? 1 : -1) as Side);
                        return;
                    }
                    const goes = now + speed * TOSS;
                    const place = now > 0 ? most : least;
                    const opens = now !== 0 && Math.abs(goes) > ACTION / 2 && goes * now > 0;
                    moveTo(opens ? place : 0, speed);
                    scheduleOnRN(end, opens ? place : 0);
                },
            }),
            [most, least, width, direction, x, start, way, far, full, moveTo, begin, end, runFirst]
        )
    );

    useTestPress(
        testPress ?? "",
        testPress
            ? () => {
                  begin(trailing.length ? -1 : 1);
                  setOpen(true);
                  x.set(trailing.length ? least : most);
              }
            : null
    );

    const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() * direction }] }));
    const shown = side === 1 ? leading : side === -1 ? trailing : NONE;
    return (
        <GestureDetector gesture={pan}>
            <View
                collapsable={false}
                // As in the system's lists: a tap beside the open row closes it and does nothing else.
                onStartShouldSetResponderCapture={() => !!closeOther && closeOther !== closeThis}
                onResponderGrant={closeSwiped}
                onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
                style={{ overflow: "hidden" }}
            >
                {side && shown.length ? (
                    <View
                        // Said with the row, as its actions.
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        style={StyleSheet.absoluteFill}
                    >
                        {shown
                            .map((action, index) => (
                                <Behind
                                    key={action.key}
                                    action={action}
                                    index={index}
                                    count={shown.length}
                                    side={side}
                                    direction={direction}
                                    width={width}
                                    x={x}
                                    full={full}
                                    onPress={() => {
                                        haptics.selection();
                                        close();
                                        action.run();
                                    }}
                                />
                            ))
                            // The first one lies on the others, so that it can cover them.
                            .reverse()}
                    </View>
                ) : null}
                <Animated.View style={row}>
                    <View pointerEvents={open ? "none" : "auto"}>{children}</View>
                    {open ? (
                        <Pressable
                            testID="close-swiped"
                            accessible={false}
                            onPress={close}
                            style={StyleSheet.absoluteFill}
                        />
                    ) : null}
                </Animated.View>
            </View>
        </GestureDetector>
    );
}

/** One action behind the row. It is as wide as the row and only moves, so nothing is laid out. */
function Behind({
    action,
    index,
    count,
    side,
    direction,
    width,
    x,
    full,
    onPress,
}: {
    action: RowAction;
    index: number;
    count: number;
    side: Side;
    direction: number;
    width: number;
    x: SharedValue<number>;
    full: SharedValue<number>;
    onPress: () => void;
}) {
    const ground = useAnimatedStyle(() => {
        const seen = Math.abs(x.get());
        const share = (seen * (index + 1)) / count;
        const edge = index === 0 ? interpolate(full.get(), [0, 1], [share, seen]) : share;
        return { transform: [{ translateX: -side * direction * (width - edge) }] };
    });
    // A row of very large text is taller than what is seen over the bars: the words stand at its
    // top, and not in its middle, behind them.
    const large = useLargeText();
    const label = useAnimatedStyle(() => {
        const room = Math.max(0, Math.abs(x.get()) / count - ACTION) / 2;
        // In the middle of its share; at the row once it takes all of it.
        return {
            transform: [{ translateX: -side * direction * room * (1 - full.get()) }],
        };
    });
    return (
        <Animated.View
            style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors[action.color] },
                ground,
                { alignItems: side === 1 ? "flex-end" : "flex-start" },
            ]}
        >
            <Pressable onPress={onPress} style={{ flex: 1 }}>
                {({ pressed }) => (
                    <Animated.View
                        style={[
                            {
                                flex: 1,
                                width: ACTION,
                                alignItems: "center",
                                justifyContent: large ? "flex-start" : "center",
                                paddingTop: large ? spacing.lg : 0,
                                gap: spacing.xs,
                                paddingHorizontal: spacing.xs,
                                opacity: pressed ? 0.6 : 1,
                            },
                            label,
                        ]}
                    >
                        <SymbolView
                            name={action.icon}
                            weight="medium"
                            tintColor={colors.background}
                            size={22}
                        />
                        <ThemedText
                            variant="caption"
                            numberOfLines={2}
                            // A share of the row cannot grow; the menu says it at every size.
                            maxFontSizeMultiplier={1.3}
                            style={{
                                textAlign: "center",
                                fontWeight: "600",
                                color: colors.background,
                            }}
                        >
                            {action.title}
                        </ThemedText>
                    </Animated.View>
                )}
            </Pressable>
        </Animated.View>
    );
}
