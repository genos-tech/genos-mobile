/** The rows of the "Agent work" view. */
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Button } from "@/components/button";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { noonOf } from "@/features/capture/use-capture";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing, useIconScale, useLargeText } from "@/theme";
import type { Answer, BoardListName, BoardRow, BoardUpdate } from "@shared/agent-board";
import { format } from "@shared/format";
import { appFamily, VIA_APP_NAMES } from "@shared/via-app";

type Words = ReturnType<typeof useMessages>["agentWork"];

/**
 * Every read makes new objects, and every draw of the view new functions: a row is drawn again
 * only if what it says changed. A row's function must so depend on nothing but what it says.
 */
function saysTheSame<P extends { times: Times }>(a: P, b: P): boolean {
    const said = (props: P) =>
        JSON.stringify(props, (key, value) => (key === "times" ? undefined : value));
    return a.times === b.times && said(a) === said(b);
}

export function appName(app: string | null, t: Words): string | null {
    if (!app) return null;
    const family = appFamily(app);
    if (family) return VIA_APP_NAMES[family];
    return app === "api_key" ? t.apiKey : t.otherApp;
}

const pickedUpText = (
    { app, at }: NonNullable<Answer["pickedUp"]>,
    t: Words,
    times: Times,
    now: number
): string => {
    const family = appFamily(app);
    const time = times.moment(at, now);
    return family
        ? format(t.pickedUpBy, { app: VIA_APP_NAMES[family], time })
        : format(t.pickedUpByApp, { time });
};

/** What is said of a question that was just answered here. */
export const answeredHere = (
    answer: string,
    pickedUp: Answer["pickedUp"],
    t: Words,
    times: Times,
    now: number
): string =>
    pickedUp
        ? `${format(t.answer, { answer })}. ${pickedUpText(pickedUp, t, times, now)}`
        : format(t.saved, { answer });

/** What the view knows of a task besides its name: "2 min ago", "Due today". */
export function signals(
    list: BoardListName,
    row: BoardRow,
    today: string,
    t: Words,
    times: Times,
    now: number
): string[] {
    if (list === "active" && row.at) {
        const minutes = Math.max(0, Math.floor((now - row.at) / 60_000));
        return [minutes < 1 ? t.justNow : format(t.minutesAgo, { count: minutes })];
    }
    if (list === "finished" && row.at) {
        return [format(t.reportedDone, { time: times.moment(row.at, now) })];
    }
    if (list === "unconfirmed" && row.at) {
        return [format(t.lastSign, { time: times.moment(row.at, now) })];
    }
    if (list !== "planned") return [];
    if (!row.due || row.due > today) return [t.ready, t.notStarted];
    return [
        row.due === today
            ? t.dueToday
            : format(t.due, { date: times.coming(noonOf(row.due), now, "inside") }),
        t.notStarted,
    ];
}

const updateText = (update: BoardUpdate, t: Words): string =>
    update.kind === "status" ? format(t.status, { status: update.value }) : update.value;

/** The numbers at the top. A tap goes to that part. */
export function Counts({
    counts,
    onPress,
}: {
    counts: { key: string; label: string; value: number | null; shown: boolean }[];
    onPress: (key: string) => void;
}) {
    const large = useLargeText();
    const row = {
        flexDirection: "row",
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        paddingTop: spacing.sm,
    } as const;
    const tiles = (
        <>
            {counts.map(({ key, label, value, shown }) => (
                <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}, ${value ?? "–"}`}
                    accessibilityState={{ disabled: !shown }}
                    disabled={!shown}
                    onPress={() => onPress(key)}
                    style={({ pressed }) => ({
                        // Large: number and words on one line, so that a question stays in sight.
                        ...(large
                            ? { flexDirection: "row", gap: spacing.sm }
                            : { flexGrow: 1, flexBasis: 0 }),
                        minHeight: MIN_TOUCH,
                        alignItems: "center",
                        paddingVertical: spacing.sm,
                        paddingHorizontal: large ? spacing.md : spacing.xs,
                        borderRadius: radius.rows,
                        borderCurve: "continuous",
                        backgroundColor: pressed ? colors.fill : colors.surface,
                    })}
                >
                    <ThemedText
                        variant="title"
                        style={{
                            fontVariant: ["tabular-nums"],
                            color:
                                key === "needs" && shown
                                    ? colors.accentText
                                    : shown
                                      ? colors.text
                                      : colors.textTertiary,
                        }}
                    >
                        {value ?? "–"}
                    </ThemedText>
                    <ThemedText variant="caption" style={{ textAlign: "center" }}>
                        {label}
                    </ThemedText>
                </Pressable>
            ))}
        </>
    );
    return large ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={row}>
            {tiles}
        </ScrollView>
    ) : (
        <View style={row}>{tiles}</View>
    );
}

const LOOK = {
    active: { icon: "arrow.triangle.2.circlepath", color: () => colors.info },
    finished: { icon: "checkmark.circle.fill", color: () => colors.ok },
    planned: { icon: "calendar", color: () => colors.textTertiary },
    unconfirmed: { icon: "questionmark.circle", color: () => colors.warn },
} as const;

/** One task: its name, what is known of it and the newest update. Open, the last three. */
export const TaskRow = memo(function TaskRow({
    list,
    row,
    meta,
    open,
    times,
    now,
    onToggle,
    ...place
}: Place & {
    list: BoardListName;
    row: BoardRow;
    meta: string[];
    open: boolean;
    times: Times;
    now: number;
    onToggle: () => void;
}) {
    const t = useMessages().agentWork;
    const scale = useIconScale();
    const family = appFamily(row.app);
    const facts = [...meta, row.projectName, appName(row.app, t)].filter(Boolean);
    const newest = row.updates[0];
    const look = LOOK[list];
    const updates = open
        ? row.updates.map((update) => ({
              by: [times.moment(update.at, now), appName(update.app, t) ?? update.name]
                  .filter(Boolean)
                  .join(" · "),
              text: updateText(update, t),
          }))
        : [];
    return (
        <CardRow
            {...place}
            expanded={open}
            label={[
                row.title,
                ...facts,
                ...(open
                    ? updates.map(({ by, text }) => `${by}: ${text}`)
                    : newest
                      ? [updateText(newest, t)]
                      : []),
            ].join(". ")}
            onPress={onToggle}
            style={{ flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm + 3 }}
        >
            <SymbolView name={look.icon} tintColor={look.color()} size={20 * scale} />
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText numberOfLines={open ? undefined : 2}>{row.title}</ThemedText>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                    {family ? <ViaAppMark app={family} size={13} spoken /> : null}
                    <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                        {facts.join(" · ")}
                    </ThemedText>
                </View>
                {!open && newest ? (
                    <ThemedText
                        variant="footnote"
                        numberOfLines={1}
                        style={{ color: colors.textTertiary }}
                    >
                        {updateText(newest, t)}
                    </ThemedText>
                ) : null}
                {updates.map(({ by, text }, index) => (
                    <View key={index} style={{ marginTop: spacing.sm }}>
                        <ThemedText variant="caption" style={{ color: colors.textTertiary }}>
                            {by}
                        </ThemedText>
                        <ThemedText variant="secondary">{text}</ThemedText>
                    </View>
                ))}
            </View>
            <SymbolView
                name={open ? "chevron.up" : "chevron.down"}
                tintColor={colors.textTertiary}
                size={13 * scale}
            />
        </CardRow>
    );
}, saysTheSame);

/** A question that has its answer: what was said, and whether an AI app has it. */
export const AnswerRow = memo(function AnswerRow({
    answer,
    times,
    now,
    onPress,
    ...place
}: Place & { answer: Answer; times: Times; now: number; onPress: () => void }) {
    const t = useMessages().agentWork;
    const scale = useIconScale();
    const saved = format(t.answer, { answer: answer.answer });
    const picked = answer.pickedUp && pickedUpText(answer.pickedUp, t, times, now);
    const family = appFamily(answer.pickedUp?.app);
    return (
        <CardRow
            {...place}
            label={[answer.question, saved, picked].filter(Boolean).join(". ")}
            onPress={onPress}
            style={{ flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm + 3 }}
        >
            <SymbolView name="checkmark" tintColor={colors.ok} size={20 * scale} />
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText variant="secondary" numberOfLines={2}>
                    {answer.question}
                </ThemedText>
                <ThemedText>{saved}</ThemedText>
                {picked ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        {family ? <ViaAppMark app={family} size={13} spoken /> : null}
                        <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                            {picked}
                        </ThemedText>
                    </View>
                ) : null}
            </View>
        </CardRow>
    );
}, saysTheSame);

/** Under an open task. */
export function OpenTaskRow({ onPress, ...place }: Place & { onPress: () => void }) {
    const t = useMessages().agentWork;
    return (
        <CardRow {...place} label={t.openTask} onPress={onPress} style={{ paddingVertical: 12 }}>
            <ThemedText style={{ color: colors.accentText, fontWeight: "600" }}>
                {t.openTask}
            </ThemedText>
        </CardRow>
    );
}

/** For a person who has not connected an AI app: what the view is for, and one button. */
export function ConnectButton({ onPress }: { onPress: () => void }) {
    const t = useMessages().agentWork;
    return (
        <Button
            variant="primary"
            title={t.introButton}
            accessibilityRole="link"
            onPress={onPress}
        />
    );
}
