/** What can be done with an answer: rate it, keep it, and take back what it changed. */
import { router } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { Button } from "@/components/button";
import { Menu } from "@/components/menu";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { openTarget } from "@/features/links/open-target";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, icons, MIN_TOUCH, spacing } from "@/theme";
import type { Ask, AskTurn } from "@shared/ask";
import { taskText } from "@shared/ask-save";
import type { UndoStep } from "@shared/ask-undo";
import { format } from "@shared/format";
import { GENOS_WEB_HOST } from "@shared/links";

import { sourceName } from "./sources";

const BUTTON = {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: -spacing.sm,
} as const;

function Icon({
    name,
    on = false,
    label,
    onPress,
}: {
    name: SymbolViewProps["name"];
    on?: boolean;
    label: string;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={onPress}
            style={({ pressed }) => [BUTTON, { opacity: pressed ? 0.5 : 1 }]}
        >
            <SymbolView
                name={name}
                tintColor={on ? colors.accentText : colors.textSecondary}
                size={19}
            />
        </Pressable>
    );
}

export function Rate({ turn, ask }: { turn: AskTurn; ask: Ask | null }) {
    const t = useMessages().ask.rate;
    const rate = (rating: 1 | -1) => {
        haptics.selection();
        void ask?.rate(turn.id, rating).then((saved) => saved || Alert.alert(t.failed));
    };
    // Without the server's name for it there is nothing to rate.
    if (!turn.runId) return null;
    const { rating } = turn;
    return (
        <View style={{ flexDirection: "row" }}>
            <Icon
                name={rating === 1 ? "hand.thumbsup.fill" : "hand.thumbsup"}
                on={rating === 1}
                label={t.good}
                onPress={() => rate(1)}
            />
            <Icon
                name={rating === -1 ? "hand.thumbsdown.fill" : "hand.thumbsdown"}
                on={rating === -1}
                label={t.bad}
                onPress={() => rate(-1)}
            />
        </View>
    );
}

/** As a note at once, or as a task through the sheet, where its project is chosen. */
export function Save({
    turn,
    ask,
    offline,
}: {
    turn: AskTurn;
    ask: Ask | null;
    offline: boolean;
}) {
    const messages = useMessages();
    const t = messages.ask.save;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const nameOf = (source: Parameters<typeof sourceName>[0]) =>
        sourceName(source, messages.ask.source);
    const note = () => {
        if (!data) return;
        const words = {
            userId: data.userId,
            fallback: t.title,
            intro: (question: string) => format(t.intro, { question }),
            nameOf,
            web: `https://${GENOS_WEB_HOST}`,
        };
        void ask?.saveAsNote(turn.id, words).then((how) => {
            if (how === "saved") {
                haptics.success();
                announce(t.saved);
            } else Alert.alert(how === "limit" ? t.limit : t.failed);
        });
    };
    const task = () => {
        if (!data) return;
        const text = taskText(turn, { nameOf, fallback: t.title });
        const taken = data.capture.take({ kind: "task", text, project: null, source: null });
        // The text is in the sheet all the same.
        taken.catch(() => {});
        router.push("/capture");
    };
    if (turn.saving) {
        return (
            <View accessible accessibilityLabel={t.saving} style={BUTTON}>
                <ActivityIndicator />
            </View>
        );
    }
    return (
        <Menu
            label={t.open}
            testPress="ask-save"
            items={[
                ...(turn.noteId || offline
                    ? []
                    : [{ title: t.note, icon: "doc.text" as const, run: note }]),
                { title: t.task, icon: icons.task, run: task },
            ]}
            style={BUTTON}
        >
            <SymbolView name="square.and.arrow.down" tintColor={colors.textSecondary} size={19} />
        </Menu>
    );
}

export function SavedNote({ noteId }: { noteId: string }) {
    const t = useMessages().ask.save;
    return (
        <Line icon="checkmark.circle" color={colors.ok} text={t.saved}>
            <Button
                small
                title={t.see}
                onPress={() =>
                    openTarget({ app: { screen: "note", id: noteId, kind: "personal" } })
                }
            />
        </Line>
    );
}

function Line({
    icon,
    color,
    text,
    onPress,
    children,
}: {
    icon: SymbolViewProps["name"];
    color: typeof colors.ok;
    text: string;
    /** The line opens what it names. */
    onPress?: () => void;
    children?: React.ReactNode;
}) {
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
            <SymbolView name={icon} tintColor={color} size={20} />
            <ThemedText
                variant="secondary"
                accessibilityRole={onPress ? "link" : undefined}
                onPress={onPress}
                style={[{ flex: 1 }, onPress && { color: colors.accentText }]}
            >
                {text}
            </ThemedText>
            {children}
        </View>
    );
}

/** One line for each change that was made and can still be taken back, or was. */
export function Changes({
    turn,
    ask,
    offline,
}: {
    turn: AskTurn;
    ask: Ask | null;
    offline: boolean;
}) {
    // As of when the answer came on screen: after that the server says when it is too late.
    const [now] = useState(() => Date.now());
    const steps = (turn.undo ?? []).filter((one) => one.state !== "ready" || one.until > now);
    return steps.map((step) => (
        <Change
            key={step.stepId}
            step={step}
            offline={offline}
            onUndo={() => {
                haptics.selection();
                void ask?.undo(turn.id, step.stepId);
            }}
        />
    ));
}

function Change({
    step,
    offline,
    onUndo,
}: {
    step: UndoStep;
    offline: boolean;
    onUndo: () => void;
}) {
    const t = useMessages().ask.undo;
    const made: Record<string, string> = t.made;
    const { state, did, why, task } = step;
    const change = task
        ? format(t.made.named, { name: task.title })
        : (made[step.tool] ?? t.made.other);
    if (state === "undone") {
        const said = did ? t.done[did] : t.done.plain;
        return (
            <Line icon="arrow.uturn.backward.circle" color={colors.textSecondary} text={said} />
        );
    }
    if (state === "refused" && why !== "failed") {
        return (
            <Line
                icon="exclamationmark.circle"
                color={colors.danger}
                text={t.why[why ?? "failed"]}
            />
        );
    }
    const failed = state === "refused";
    return (
        <Line
            icon={failed ? "exclamationmark.circle" : "checkmark.circle"}
            color={failed ? colors.danger : colors.ok}
            text={failed ? t.why.failed : change}
            onPress={
                task && !failed
                    ? () =>
                          openTarget({
                              app: {
                                  screen: "task",
                                  id: task.id,
                                  ...(task.projectId && { projectId: task.projectId }),
                              },
                          })
                    : undefined
            }
        >
            <Button
                small
                title={state === "undoing" ? t.undoing : t.button}
                accessibilityHint={format(t.of, { change })}
                disabled={offline || state === "undoing"}
                onPress={onUndo}
            />
        </Line>
    );
}
