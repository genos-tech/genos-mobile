/**
 * A long section shows its first few, then "Show all (n)"; opened, "Show less". One way for
 * every section in the app:
 *
 *     const { isOpen, toggle } = useShowAll();
 *     const closing = useBackToHeading(list, rows); // Only for a FlatList.
 *     const { shown, more } = firstFew(items, isOpen("tasks:wip"));
 *     // Draw `shown`, and when `more`, as the last row of the card:
 *     <ShowMoreRow count={items.length} list="In progress" open={isOpen("tasks:wip")}
 *         first={false} last onPress={(row) => { closing(open, row, "heading:wip"); toggle("tasks:wip"); }} />
 */
import { SymbolView } from "expo-symbols";
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef } from "react";
import { type FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useChoice } from "@/features/choices/choices";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing, useIconScale } from "@/theme";
import { withShowAll } from "@shared/choices";
import { format } from "@shared/format";

import { CardRow, type Place } from "./rows";
import { ThemedText } from "./themed-text";

/** So many show before a section is opened. */
export const FIRST_FEW = 5;

/** What of a section is drawn, and whether it ends with the row that opens or closes it. */
export function firstFew<T>(items: readonly T[], open: boolean, few = FIRST_FEW) {
    // A row that would hide one row only is that row's place, so the row shows instead.
    const more = items.length > few + 1;
    return { shown: more && !open ? items.slice(0, few) : items, more };
}

/** Which sections are opened in full, kept on the device. A key names one section for good. */
export function useShowAll() {
    const [all, setAll] = useChoice("showAll");
    const isOpen = useCallback((key: string) => all.includes(key), [all]);
    const toggle = useCallback((key: string) => setAll((now) => withShowAll(now, key)), [setAll]);
    return { isOpen, toggle };
}

/** The height of the bar at the top, once its large title is scrolled away. */
const BAR = 44;

/**
 * A section closed from below takes its own rows off the screen, and the person with them. Say
 * so before closing; the list then goes back to the row named `heading`.
 */
export function useBackToHeading<T extends { key: string }>(
    scroller: RefObject<FlatList<T> | null>,
    rows: readonly T[]
) {
    const barEnd = useSafeAreaInsets().top + BAR;
    const closed = useRef<{ row: ComponentRef<typeof View>; heading: string } | null>(null);
    useEffect(() => {
        const last = closed.current;
        if (!last) return;
        closed.current = null;
        requestAnimationFrame(() =>
            last.row.measureInWindow((_x, y) => {
                const index = rows.findIndex((row) => row.key === last.heading);
                if (y < barEnd && index >= 0) {
                    scroller.current?.scrollToIndex({ index, viewOffset: barEnd });
                }
            })
        );
    }, [rows, barEnd, scroller]);
    return useCallback((open: boolean, row: ComponentRef<typeof View> | null, heading: string) => {
        closed.current = open && row ? { row, heading } : null;
    }, []);
}

/** The last row of a long section, inside its card. */
export function ShowMoreRow({
    count,
    list,
    open,
    first,
    last,
    onSheet,
    onPress,
}: Place & {
    /** How many the section has in all. */
    count: number;
    /** The heading of the section, so that a screen reader says which one it opens. */
    list: string;
    open: boolean;
    onSheet?: boolean;
    /** With the row itself, for `useBackToHeading`. */
    onPress: (row: ComponentRef<typeof View> | null) => void;
}) {
    const t = useMessages().showMore;
    const scale = useIconScale();
    const row = useRef<ComponentRef<typeof View>>(null);
    const title = open ? t.less : format(t.all, { count });
    return (
        // Not flattened away: it is measured after the section closes.
        <View collapsable={false} ref={row}>
            <CardRow
                first={first}
                last={last}
                onSheet={onSheet}
                label={`${title}, ${list}`}
                expanded={open}
                onPress={() => onPress(row.current)}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    minHeight: MIN_TOUCH,
                    paddingVertical: spacing.sm + 3,
                }}
            >
                <ThemedText style={{ flex: 1, color: colors.accentText }}>{title}</ThemedText>
                <SymbolView
                    name={open ? "chevron.up" : "chevron.down"}
                    tintColor={colors.accentText}
                    size={14 * scale}
                />
            </CardRow>
        </View>
    );
}
