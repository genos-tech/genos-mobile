import { SymbolView } from "expo-symbols";
import { type ComponentRef, useRef, useState } from "react";
import { Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";

import { markedRuns } from "@/components/marked-text";
import { SendButton } from "@/components/send-button";
import { ThemedText } from "@/components/themed-text";
import { Surface } from "@/features/chat/composer";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, radius, spacing, type, useLargeText } from "@/theme";
import type { Ask } from "@shared/ask";
import {
    type AskAbout,
    type AskRef,
    askTrigger,
    insertRef,
    refsIn,
    signOf,
    tokenOf,
} from "@shared/ask-refs";
import { format } from "@shared/format";

import { leave } from "./leave";
import { Suggestions } from "./suggestions";

/**
 * Where a question is typed. While Genos answers, the button that sends stops the answer. "@",
 * "#" and "/" offer what can be named, and what the conversation is about stands over the field.
 */
export function AskField({
    ask,
    text,
    running,
    offline,
    first,
    opening,
    about,
}: {
    /** Null while what is kept on the device is being opened: nothing typed could be kept. */
    ask: Ask | null;
    text: string;
    running: boolean;
    offline: boolean;
    /** Nothing was asked yet. */
    first: boolean;
    /** An earlier conversation is on its way: the question would not know where to go. */
    opening: boolean;
    about?: AskAbout | null;
}) {
    const t = useMessages().ask;
    const large = useLargeText();
    const { height } = useWindowDimensions();
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    const canSend = !!ask && !offline && !opening && text.trim() !== "";
    const on = running || canSend;
    // Until the field says where its cursor is, it is at the end: text can arrive from elsewhere.
    const [cursor, setCursor] = useState(Number.MAX_SAFE_INTEGER);
    /** Where the cursor is put after a choice. Given once, then the field has it. */
    const [jump, setJump] = useState<number>();
    const at = Math.min(cursor, text.length);
    const trigger = askTrigger(text, at, ask?.get().picked);
    // What was chosen and still stands in the question, coloured as in a message.
    const marks = refsIn(text, ask?.get().picked ?? [])
        .filter((ref) => signOf(ref) !== "/")
        .map(tokenOf);
    const runs = markedRuns(text, marks);
    // React Native colours a field by runs in place of `value`. Only with something to colour:
    // all other typing stays as it was. While Japanese is being composed it compares only the
    // letters, so the colours do not break the composition.
    const coloured = runs.some((run) => run.style) ? runs : undefined;
    const pick = (ref: AskRef) => {
        if (!trigger) return;
        const next = insertRef(text, at, trigger.from, ref);
        ask?.pick(ref);
        ask?.write(next.text);
        setCursor(next.cursor);
        setJump(next.cursor);
    };

    useTestPress("ask-write", ask && (() => field.current?.focus()));

    return (
        <View style={{ gap: spacing.sm }}>
            {trigger && !running ? (
                <Suggestions ask={ask} sign={trigger.sign} query={trigger.query} onPick={pick} />
            ) : null}
            {about ? <About about={about} ask={ask} /> : null}
            <Surface>
                <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                    <TextInput
                        ref={field}
                        value={coloured ? undefined : text}
                        onChangeText={ask?.write}
                        selection={jump === undefined ? undefined : { start: jump, end: jump }}
                        onSelectionChange={({ nativeEvent: { selection } }) => {
                            setCursor(selection.end);
                            setJump(undefined);
                        }}
                        editable={!!ask}
                        multiline
                        placeholder={large ? t.writeShort : first ? t.write : t.writeMore}
                        placeholderTextColor={colors.textSecondary}
                        accessibilityLabel={t.writeShort}
                        selectionColor={colors.accent}
                        style={[
                            type.body.style,
                            {
                                flex: 1,
                                minHeight: MIN_TOUCH,
                                maxHeight: height * 0.3,
                                paddingVertical: 11,
                                paddingStart: 16,
                                writingDirection: "auto",
                            },
                        ]}
                    >
                        {coloured?.map((run, index) => (
                            <Text key={index} style={run.style}>
                                {run.text}
                            </Text>
                        ))}
                    </TextInput>
                    <SendButton
                        label={running ? t.stop : t.send}
                        icon={running ? "stop.fill" : "arrow.up"}
                        ready={on}
                        busy={false}
                        onPress={() => (running ? ask?.stop() : ask?.send())}
                    />
                </View>
            </Surface>
        </View>
    );
}

/** What every question is about. A tap on the cross leaves it, for a new conversation. */
function About({ about, ask }: { about: AskAbout; ask: Ask | null }) {
    const messages = useMessages();
    const t = messages.ask.about;
    const name =
        about.kind === "task" ? format(t.task.chip, { name: about.label }) : t.thread.chip;
    const drop = () => ask && leave(ask.get(), messages, () => ask.startNew());
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}. ${t.leave}`}
            onPress={drop}
            style={({ pressed }) => ({
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: MIN_TOUCH,
                maxWidth: "100%",
                paddingHorizontal: 14,
                paddingVertical: 6,
                borderRadius: radius.full,
                borderCurve: "continuous",
                backgroundColor: pressed ? colors.fill2 : colors.fill,
            })}
        >
            <SymbolView
                name={
                    about.kind === "task"
                        ? "checkmark.circle"
                        : "bubble.left.and.text.bubble.right"
                }
                tintColor={colors.accentText}
                size={16}
            />
            <ThemedText
                variant="footnote"
                // A task's title can be long: cut, and said whole.
                numberOfLines={2}
                style={{ flexShrink: 1, color: colors.text }}
            >
                {name}
            </ThemedText>
            <SymbolView name="xmark" tintColor={colors.textSecondary} size={12} />
        </Pressable>
    );
}
