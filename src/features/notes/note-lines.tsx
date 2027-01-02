/** The rows of the note lists. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ComponentProps, memo } from "react";
import { I18nManager, View, Switch } from "react-native";

import { CardRow, type Place, ROW_START } from "@/components/rows";
import { spokenActions } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { NoteRow } from "@shared/notes";

const ICON = 24;
const GAP = 14;

/** A section or a folder: opens a list. */
export function PlaceLine({
    icon,
    name,
    count,
    first,
    last,
    spoken,
    closed,
    onOpen,
}: Place & {
    icon: SymbolViewProps["name"];
    name: string;
    /** Not said where it is not known without asking for it. */
    count?: number;
    /** A closed milestone: faded, and said so. */
    closed?: boolean;
    spoken?: ComponentProps<typeof CardRow>["spoken"];
    onOpen: () => void;
}) {
    const t = useMessages();
    const scale = useIconScale();
    return (
        <CardRow
            first={first}
            last={last}
            indent={ICON * scale + GAP}
            label={[
                name,
                closed ? t.notes.closed : "",
                count === undefined ? "" : format(t.notes.count, { count }),
            ]
                .filter(Boolean)
                .join(", ")}
            spoken={spoken}
            onPress={onOpen}
            style={{ flexDirection: "row", alignItems: "center", gap: GAP, paddingVertical: 12 }}
        >
            <SymbolView
                name={icon}
                tintColor={closed ? colors.textTertiary : colors.accentText}
                size={ICON * scale}
            />
            <ThemedText style={{ flex: 1, color: closed ? colors.textSecondary : colors.text }}>
                {name}
            </ThemedText>
            <ThemedText style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>
                {count}
            </ThemedText>
            <SymbolView name="chevron.forward" tintColor={colors.textTertiary} size={14 * scale} />
        </CardRow>
    );
}

/** Shows or hides the closed milestones: a switch, and how many there are. */
export function ClosedLine({
    count,
    shown,
    onToggle,
}: {
    count: number;
    shown: boolean;
    onToggle: () => void;
}) {
    const t = useMessages();
    const scale = useIconScale();
    return (
        <CardRow
            first
            last
            label={`${t.notes.closedMilestones}, ${count}`}
            on={shown}
            onPress={onToggle}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: 44,
                paddingVertical: 12,
            }}
        >
            <SymbolView
                name={shown ? "eye" : "eye.slash"}
                tintColor={shown ? colors.accentText : colors.textTertiary}
                size={ICON * scale}
            />
            <ThemedText style={{ flex: 1, color: shown ? colors.text : colors.textSecondary }}>
                {t.notes.closedMilestones}
            </ThemedText>
            <ThemedText style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>
                {count}
            </ThemedText>
            {/* The row is the switch: this one shows what a tap will do. */}
            <View pointerEvents="none" accessibilityElementsHidden>
                <Switch value={shown} trackColor={{ true: colors.accent }} />
            </View>
        </CardRow>
    );
}

/** A note under a note is moved in, but never so far that its title has no room. */
const STEP = 18;
const DEEPEST = 4;
/** The turned arrow in front of it. */
const TURN = 15;

/** One note. Drawn again only when it, the day or the language changes. */
export const NoteLine = memo(function NoteLine({
    note,
    detail,
    depth = 0,
    first,
    last,
    today,
    times,
    starred,
    onStar,
    onOpen,
}: Place & {
    note: NoteRow;
    /** What this list does not say already: where the note is. */
    detail: string;
    depth?: number;
    today: number;
    times: Times;
    starred: boolean;
    /** Left out: it cannot be starred now. */
    onStar?: (note: NoteRow, on: boolean) => void;
    onOpen: (note: NoteRow) => void;
}) {
    const t = useMessages();
    const large = useLargeText();
    const title = note.title || t.notes.untitled;
    const star = starred ? t.notes.folder.unstar : t.notes.folder.star;
    const time = note.at ? times.short(note.at, today) : "";
    const under = depth ? t.notes.under : "";
    const scale = useIconScale();
    const mark = depth ? (TURN + spacing.sm) * scale : 0;
    const indent = depth ? (Math.min(depth, DEEPEST) - 1) * STEP + mark : 0;
    const when = time ? (
        <ThemedText
            variant="footnote"
            style={{ color: colors.textTertiary, fontVariant: ["tabular-nums"] }}
        >
            {time}
        </ThemedText>
    ) : null;
    return (
        <CardRow
            first={first}
            last={last}
            indent={indent}
            label={[title, under, detail, time].filter(Boolean).join(". ")}
            spoken={
                onStar &&
                spokenActions({ key: "favorite", title: star, run: () => onStar(note, !starred) })
            }
            onPress={() => onOpen(note)}
            style={{
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : 12,
                paddingTop: 11,
                paddingBottom: 12,
            }}
        >
            {depth ? (
                // Says that it belongs to the note above it. How far it is moved in tells how deep.
                <View style={{ position: "absolute", top: 14, start: ROW_START + indent - mark }}>
                    <SymbolView
                        name={I18nManager.isRTL ? "arrow.turn.down.left" : "arrow.turn.down.right"}
                        tintColor={colors.textTertiary}
                        size={TURN * scale}
                    />
                </View>
            ) : null}
            <View style={{ flex: large ? undefined : 1, gap: 2, marginStart: indent }}>
                <ThemedText
                    numberOfLines={large ? undefined : 2}
                    style={{
                        fontWeight: "500",
                        color: note.title ? colors.text : colors.textSecondary,
                    }}
                >
                    {title}
                </ThemedText>
                {detail ? (
                    <ThemedText
                        variant="secondary"
                        numberOfLines={large ? 2 : 1}
                        style={{ color: colors.textSecondary }}
                    >
                        {detail}
                    </ThemedText>
                ) : null}
            </View>
            {when ? (
                <View style={large ? { marginStart: indent } : { paddingTop: 3 }}>{when}</View>
            ) : null}
        </CardRow>
    );
});
