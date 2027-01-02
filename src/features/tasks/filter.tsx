import { Stack } from "expo-router";
import { type ColorValue, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { type Messages, useMessages } from "@/i18n";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import type { TaskFilter } from "@shared/task-list";

import { STATUS } from "./status";

export const PROJECT_FILTERS = [
    "all",
    "mine",
    "Open",
    "WIP",
    "Blocked",
    "Pending",
    "Closed",
] as const satisfies readonly TaskFilter[];
/** All of these are the person's own, and none is finished. */
export const MY_FILTERS = ["all", "Open", "WIP", "Blocked", "Pending"] as const;

export const filterName = (filter: TaskFilter, t: Messages): string =>
    filter === "all" || filter === "mine" ? t.tasks.filter[filter] : filter;

const iconOf = (filter: TaskFilter) =>
    filter === "all" ? "tray.full" : filter === "mine" ? "person" : STATUS[filter].icon;

/** The choices of a filter, the current one ticked. */
const filterActions = (
    filters: readonly TaskFilter[],
    value: TaskFilter,
    onChange: (filter: TaskFilter) => void,
    t: Messages
) =>
    filters.map((filter) => (
        <Stack.Toolbar.MenuAction
            key={filter}
            icon={iconOf(filter) as "circle"}
            isOn={filter === value}
            onPress={() => onChange(filter)}
        >
            {filterName(filter, t)}
        </Stack.Toolbar.MenuAction>
    ));

const filterIcon = (value: TaskFilter) =>
    value === "all" ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill";

/** The button in the bar, with the system's menu. Not a component: the bar looks for the menu. */
export const filterMenu = (
    filters: readonly TaskFilter[],
    value: TaskFilter,
    onChange: (filter: TaskFilter) => void,
    t: Messages
) => (
    <Stack.Toolbar.Menu
        key="filter"
        icon={filterIcon(value)}
        accessibilityLabel={
            value === "all"
                ? t.tasks.filter.open
                : `${t.tasks.filter.open}, ${filterName(value, t)}`
        }
    >
        {filterActions(filters, value, onChange, t)}
    </Stack.Toolbar.Menu>
);

/** The same choices as one line of another menu, where the bar has no room for a button. */
export const filterSubmenu = (
    filters: readonly TaskFilter[],
    value: TaskFilter,
    onChange: (filter: TaskFilter) => void,
    t: Messages
) => (
    <Stack.Toolbar.Menu key="filter" icon={filterIcon(value)} title={t.tasks.filter.open}>
        {filterActions(filters, value, onChange, t)}
    </Stack.Toolbar.Menu>
);

/** What the list is narrowed to, and the way back. */
export function FilterChip({ value, onClear }: { value: TaskFilter; onClear: () => void }) {
    const t = useMessages();
    if (value === "all") return null;
    return <Chip name={filterName(value, t)} back={t.tasks.filter.remove} onClear={onClear} />;
}

export function Chip({
    name,
    back,
    tint,
    onClear,
}: {
    name: string;
    /** The colors of what it shows, such as a tag. Otherwise it is grey. */
    tint?: { ground: ColorValue; words: ColorValue };
    /** What a tap does, for a screen reader. */
    back: string;
    onClear: () => void;
}) {
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={`${name}. ${back}`}
            onPress={onClear}
            style={{
                flexDirection: "row",
                minHeight: MIN_TOUCH,
                alignItems: "center",
                paddingHorizontal: spacing.md,
            }}
        >
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    minHeight: 34,
                    paddingVertical: 6,
                    paddingStart: 14,
                    paddingEnd: 11,
                    borderRadius: radius.full,
                    backgroundColor: tint?.ground ?? colors.fill2,
                }}
            >
                <ThemedText
                    variant="secondary"
                    style={{ fontWeight: "500", color: tint?.words ?? colors.text }}
                >
                    {name}
                </ThemedText>
                <LineSymbol
                    name="xmark"
                    tintColor={tint?.words ?? colors.textSecondary}
                    size={12}
                />
            </View>
        </Press>
    );
}
