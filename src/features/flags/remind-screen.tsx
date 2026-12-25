import DateTimePicker from "@react-native-community/datetimepicker";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { TakingShape } from "@/components/loading/taking-shape";
import { Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { reminderTimes } from "@/features/capture/days";
import { retryData, useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
import type { Flags, RemindOutcome } from "@shared/flags";
import { format } from "@shared/format";

import { useFlagActions, useReminder } from "./use-flags";

/** As far ahead as the server takes one. */
const LONGEST_MS = 365 * 86_400_000;

type Preset = "minutes" | "hour" | "hours" | "tomorrow" | "monday";
type Place = Preset | "custom" | "remove";

/** The same choices as in the web app. On a Sunday the last two are one. */
function presets(now: number): [Preset, number][] {
    const { minutes, hour, hours, mornings } = reminderTimes(now);
    const [tomorrow, monday] = mornings;
    return [
        ["minutes", minutes],
        ["hour", hour],
        ["hours", hours],
        ["tomorrow", tomorrow!],
        ...(monday === undefined ? [] : [["monday", monday] as [Preset, number]]),
    ];
}

/** When the person wants to be reminded of one message. */
export function RemindScreen({ messageId }: { messageId: string }) {
    const t = useMessages();
    const flags = useFlagActions();
    const failed = useDataState().status === "failed";
    const ready = flags !== null;
    useEffect(() => {
        if (ready) markScreenOpened("remind");
    }, [ready]);
    if (flags) return <RemindSheet flags={flags} messageId={messageId} />;
    return failed ? (
        <Message icon="exclamationmark.circle" title={t.error.title}>
            <Button title={t.error.retry} onPress={retryData} />
        </Message>
    ) : (
        <TakingShape shape="sheet" />
    );
}

function RemindSheet({ flags, messageId }: { flags: Flags; messageId: string }) {
    const t = useMessages().remind;
    const times = useTimes();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const large = useLargeText();
    const current = useReminder(messageId);
    /** The times that are shown are those of the moment the sheet came up. */
    const [now] = useState(() => Date.now());
    const [custom, setCustom] = useState(() => current ?? reminderTimes(now).mornings[0]!);
    const [busy, setBusy] = useState<Place | null>(null);
    const [problem, setProblem] = useState<{ place: Place; text: string } | null>(null);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    const run = async (place: Place, work: () => Promise<RemindOutcome>, done: string) => {
        if (busy) return;
        setBusy(place);
        setProblem(null);
        const outcome = await work().catch(() => "unsure" as const);
        const text =
            outcome === "done"
                ? done
                : outcome === "refused" && place === "remove"
                  ? t.notRemoved
                  : t[outcome];
        if (!here.current) {
            // The sheet is gone, and the person believes that it worked.
            if (outcome !== "done") Alert.alert(place === "remove" ? t.remove : t.title, text);
            return;
        }
        setBusy(null);
        if (outcome === "done") {
            haptics.success();
            announce(text);
            return router.back();
        }
        setProblem({ place, text });
        haptics.error();
        announce(text);
    };
    const set = (place: Place, at: number) =>
        void run(
            place,
            () => flags.remind(messageId, at),
            format(t.saved, { time: times.ahead(at, now) })
        );
    const problemAt = (place: Place) =>
        problem?.place === place ? <Problem text={problem.text} /> : null;

    const shown = presets(now);
    return (
        <ScrollView
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: 18,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
            }}
        >
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.close}
                    onPress={() => router.back()}
                    style={({ pressed }) => ({
                        width: MIN_TOUCH,
                        height: MIN_TOUCH,
                        borderRadius: radius.full,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: colors.sheetFill,
                        opacity: pressed ? 0.6 : 1,
                    })}
                >
                    <SymbolView name="xmark" weight="semibold" tintColor={colors.text} size={16} />
                </Pressable>
                <View style={{ flex: 1, minHeight: MIN_TOUCH, justifyContent: "center", gap: 2 }}>
                    <ThemedText variant="headline" accessibilityRole="header">
                        {t.title}
                    </ThemedText>
                    <ThemedText variant="footnote">
                        {current === null
                            ? t.body
                            : format(t.current, { time: times.ahead(current, now) })}
                    </ThemedText>
                </View>
            </View>
            <View style={group}>
                {shown.map(([place, at], index) => (
                    <View key={place}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${t[place]}, ${times.ahead(at, now)}`}
                            accessibilityState={{ busy: busy === place, disabled: busy !== null }}
                            disabled={busy !== null}
                            // From this moment, and not from when the sheet came up.
                            onPress={() =>
                                set(place, new Map(presets(Date.now())).get(place) ?? at)
                            }
                            style={({ pressed }) => ({
                                flexDirection: large ? "column" : "row",
                                alignItems: large ? "flex-start" : "center",
                                justifyContent: "space-between",
                                columnGap: spacing.sm,
                                minHeight: 48,
                                paddingVertical: spacing.sm,
                                paddingHorizontal: spacing.md,
                                backgroundColor: pressed ? colors.fill2 : undefined,
                            })}
                        >
                            <ThemedText style={{ flexShrink: 1 }}>{t[place]}</ThemedText>
                            {busy === place ? (
                                <ActivityIndicator color={colors.textSecondary} />
                            ) : (
                                <ThemedText
                                    variant="secondary"
                                    style={{ fontVariant: ["tabular-nums"] }}
                                >
                                    {times.ahead(at, now)}
                                </ThemedText>
                            )}
                        </Pressable>
                        {problemAt(place)}
                        {index < shown.length - 1 ? <Line /> : null}
                    </View>
                ))}
            </View>
            {/* PLACEHOLDER on Android, where the system's picker is a dialog of its own. */}
            {Platform.OS === "ios" ? (
                <View style={[group, { padding: spacing.md, gap: 12 }]}>
                    <ThemedText variant="secondary">{t.custom}</ThemedText>
                    <View
                        style={{
                            flexDirection: large ? "column" : "row",
                            alignItems: large ? "flex-start" : "center",
                            justifyContent: "space-between",
                            gap: spacing.sm,
                        }}
                    >
                        <DateTimePicker
                            accessibilityLabel={t.custom}
                            value={new Date(custom)}
                            mode="datetime"
                            display="compact"
                            minimumDate={new Date(now)}
                            maximumDate={new Date(now + LONGEST_MS)}
                            disabled={busy !== null}
                            // The system's view has this much empty room before its first button.
                            style={{ marginStart: -9 }}
                            onChange={(_, date) => {
                                if (!date) return;
                                setCustom(date.getTime());
                                setProblem(null);
                            }}
                        />
                        <Button
                            variant="primary"
                            small
                            title={t.set}
                            busy={busy === "custom"}
                            disabled={busy !== null && busy !== "custom"}
                            onPress={() => {
                                if (custom > Date.now()) return set("custom", custom);
                                setProblem({ place: "custom", text: t.refused });
                                haptics.error();
                                announce(t.refused);
                            }}
                        />
                    </View>
                    {problemAt("custom")}
                </View>
            ) : null}
            {current === null ? null : (
                <View>
                    <Button
                        variant="danger"
                        title={t.remove}
                        busy={busy === "remove"}
                        disabled={busy !== null && busy !== "remove"}
                        style={{ backgroundColor: colors.sheetFill }}
                        onPress={() =>
                            void run("remove", () => flags.cancelReminder(messageId), t.removed)
                        }
                    />
                    {problemAt("remove")}
                </View>
            )}
        </ScrollView>
    );
}

const group = {
    borderRadius: radius.group,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: colors.sheetFill,
} as const;

const Line = () => (
    <View
        style={{
            // Room for the line: a view as thin as it can be rounded away.
            height: 1,
            marginTop: -1,
            marginStart: spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.separator,
        }}
    />
);

/** Under what was pressed. */
const Problem = ({ text }: { text: string }) => (
    <View
        style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
        }}
    >
        <SymbolView name="exclamationmark.circle.fill" tintColor={colors.danger} size={16} />
        <ThemedText
            variant="footnote"
            style={{ flexShrink: 1, fontWeight: "500", color: colors.danger }}
        >
            {text}
        </ThemedText>
    </View>
);
