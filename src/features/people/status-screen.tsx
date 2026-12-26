/** One's own status: an emoji, a few words, and when it ends by itself. */
import DateTimePicker from "@react-native-community/datetimepicker";
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Platform, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Menu, type MenuItem } from "@/components/menu";
import { Press } from "@/components/press";
import { ActionRow } from "@/components/profile";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { pickPlainEmoji } from "@/features/emoji/pick";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, spacing, type, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import {
    joinStatus,
    lengthOf,
    MOST,
    splitStatus,
    statusEnd,
    type StatusEnd,
    statusNow,
} from "@shared/my-profile";

import { Problem } from "./problem";
import { useMyProfile, useSaving } from "./use-my-profile";

/** The web app's, in its order. Everyone reads them in the language they were chosen in. */
const PRESETS = [
    ["🧠", "zone"],
    ["💨", "afk"],
    ["☕", "coffee"],
    ["🥪", "lunch"],
    ["🌴", "holiday"],
    ["🚋", "commuting"],
    ["🤒", "sick"],
    ["✈️", "traveling"],
    ["🏢", "office"],
    ["🏡", "home"],
    ["⛔", "away"],
    ["🚫", "quiet"],
] as const;
const ENDS: StatusEnd[] = ["never", "minutes", "hour", "hours", "today", "week"];
const ONLY = placeOf(0, 1);
const EMOJI = 26;
const HOUR = 3_600_000;

/** A choice counts from the moment it is saved, a picked time is that time. */
type End = StatusEnd | number;

export function StatusScreen() {
    const t = useMessages();
    const words = t.status;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const times = useTimes();
    const scale = useIconScale();
    const large = useLargeText();
    const { person, profile } = useMyProfile();
    const [now] = useState(Date.now);
    const current = statusNow(person, now);
    const endsAt = current ? (person?.statusUntil ?? null) : null;
    // The end of a day is shown as the choice that it was.
    const until =
        (["today", "week"] as const).find((one) => endsAt && statusEnd(one, now) === endsAt) ??
        endsAt;
    /** What was changed here. Until then it is what the person has. */
    const [written, setWritten] = useState<{ emoji: string; text: string } | null>(null);
    const [chosen, setChosen] = useState<End | null>(null);
    const { emoji, text } = written ?? splitStatus(current);
    const end: End = chosen ?? until ?? "never";
    const status = joinStatus(emoji, text);
    const { busy, problem, say, clear, run } = useSaving(words);
    const ready = profile !== null;
    useEffect(() => {
        if (ready) markScreenOpened("status");
    }, [ready]);

    const change = (next: Partial<{ emoji: string; text: string }>) => {
        clear();
        setWritten({ emoji, text, ...next });
    };
    const chooseEnd = (next: End) => {
        clear();
        setChosen(next);
    };
    const save = (next: string, at: End) => {
        // An emoji chosen after the words can make them too many.
        if (lengthOf(next) > MOST.status)
            return say(format(words.tooLong, { count: MOST.status }));
        if (typeof at === "number" && at <= Date.now()) return say(words.past);
        const statusUntil = typeof at === "number" ? at : statusEnd(at, Date.now());
        void run(
            () => profile!.save({ status: next, statusUntil }),
            () => {
                haptics.success();
                announce(next ? words.saved : words.cleared);
                router.back();
            }
        );
    };
    const chooseEmoji = async () => {
        const next = await pickPlainEmoji();
        if (next) change({ emoji: next });
    };

    const endWords = typeof end === "number" ? times.ahead(end, now) : words.ends[end];
    const ends: MenuItem[] = [
        ...ENDS.map((one) => ({
            title: words.ends[one],
            chosen: one === end,
            run: () => chooseEnd(one),
        })),
        {
            title: words.ends.custom,
            icon: "calendar" as const,
            chosen: typeof end === "number",
            run: () => chooseEnd(typeof end === "number" ? end : Date.now() + HOUR),
        },
    ];
    const same = status === current && (chosen === null || chosen === until);

    return (
        <>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    variant="done"
                    tintColor={colors.accent}
                    disabled={!status || same || busy || !ready}
                    onPress={() => save(status, end)}
                >
                    {busy ? words.saving : words.save}
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <ScrollView
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                contentContainerStyle={{
                    gap: spacing.md,
                    paddingTop: spacing.sm,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                <View>
                    <CardRow
                        first
                        last={false}
                        apart
                        onSheet
                        style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}
                    >
                        <Press
                            accessibilityRole="button"
                            accessibilityLabel={words.emoji}
                            accessibilityValue={{ text: emoji || words.noEmoji }}
                            disabled={busy}
                            onPress={() => void chooseEmoji()}
                            style={{
                                minWidth: MIN_TOUCH,
                                minHeight: 52,
                                // The picture stands at the edge where every row begins.
                                alignItems: "flex-start",
                                justifyContent: "center",
                            }}
                        >
                            {emoji ? (
                                <ThemedText
                                    allowFontScaling={false}
                                    style={{ fontSize: EMOJI, lineHeight: EMOJI * 1.3 }}
                                >
                                    {emoji}
                                </ThemedText>
                            ) : (
                                <SymbolView
                                    name="face.smiling"
                                    size={EMOJI}
                                    tintColor={colors.textSecondary}
                                />
                            )}
                        </Press>
                        <TextInput
                            accessibilityLabel={words.title}
                            value={text}
                            placeholder={words.empty}
                            placeholderTextColor={colors.textTertiary}
                            selectionColor={colors.accent}
                            editable={!busy}
                            maxLength={MOST.status - (emoji ? lengthOf(emoji) + 1 : 0)}
                            clearButtonMode="while-editing"
                            returnKeyType="done"
                            onChangeText={(next) => change({ text: next })}
                            style={[
                                type.body.style,
                                { flex: 1, minHeight: 52, paddingVertical: spacing.sm },
                            ]}
                        />
                    </CardRow>
                    <Menu
                        label={words.clearAfter}
                        value={endWords}
                        items={ends}
                        disabled={busy}
                        testPress="status-end"
                    >
                        {(held) => (
                            <CardRow
                                first={false}
                                last={typeof end !== "number" || Platform.OS !== "ios"}
                                onSheet
                                held={held}
                                style={{
                                    flexDirection: large ? "column" : "row",
                                    alignItems: large ? "flex-start" : "center",
                                    justifyContent: "space-between",
                                    columnGap: spacing.md,
                                    minHeight: 52,
                                    paddingVertical: spacing.sm,
                                }}
                            >
                                <ThemedText>{words.clearAfter}</ThemedText>
                                <View
                                    style={{
                                        flexShrink: 1,
                                        maxWidth: "100%",
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 6,
                                    }}
                                >
                                    <ThemedText
                                        style={{
                                            flexShrink: 1,
                                            color: colors.textSecondary,
                                            fontVariant: ["tabular-nums"],
                                        }}
                                    >
                                        {endWords}
                                    </ThemedText>
                                    <SymbolView
                                        name="chevron.up.chevron.down"
                                        size={13 * scale}
                                        tintColor={colors.textTertiary}
                                    />
                                </View>
                            </CardRow>
                        )}
                    </Menu>
                    {/* PLACEHOLDER on Android, where the system's picker is a dialog of its own. */}
                    {typeof end === "number" && Platform.OS === "ios" ? (
                        <CardRow
                            first={false}
                            last
                            apart
                            onSheet
                            style={{ paddingVertical: spacing.sm }}
                        >
                            <DateTimePicker
                                accessibilityLabel={words.clearAfter}
                                value={new Date(end)}
                                mode="datetime"
                                display="compact"
                                minimumDate={new Date(now)}
                                disabled={busy}
                                // The system's view has this much empty room before its first button.
                                style={{ marginStart: -9 }}
                                onChange={(_, date) => date && chooseEnd(date.getTime())}
                            />
                        </CardRow>
                    ) : null}
                </View>
                <Problem text={problem} />
                {current ? (
                    <ActionRow
                        place={ONLY}
                        onSheet
                        icon="xmark.circle"
                        text={words.clear}
                        color="danger"
                        busy={busy}
                        onPress={() => save("", "never")}
                    />
                ) : null}
                <View>
                    {PRESETS.map(([sign, name], index) => {
                        const preset = words.presets[name];
                        const selected = emoji === sign && text.trim() === preset;
                        return (
                            <CardRow
                                key={name}
                                {...placeOf(index, PRESETS.length)}
                                onSheet
                                indent={EMOJI + spacing.sm}
                                label={`${sign} ${preset}`}
                                selected={selected}
                                onPress={
                                    busy
                                        ? undefined
                                        : () => {
                                              haptics.selection();
                                              change({ emoji: sign, text: preset });
                                          }
                                }
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: spacing.sm,
                                    minHeight: 48,
                                    paddingVertical: spacing.sm,
                                }}
                            >
                                <ThemedText
                                    allowFontScaling={false}
                                    style={{ width: EMOJI, fontSize: 20, lineHeight: 26 }}
                                >
                                    {sign}
                                </ThemedText>
                                <ThemedText style={{ flex: 1 }}>{preset}</ThemedText>
                                {selected ? (
                                    <SymbolView
                                        name="checkmark"
                                        weight="semibold"
                                        size={15 * scale}
                                        tintColor={colors.accentText}
                                    />
                                ) : null}
                            </CardRow>
                        );
                    })}
                </View>
            </ScrollView>
        </>
    );
}
