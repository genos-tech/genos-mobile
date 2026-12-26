import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import {
    Alert,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from "react-native";

import { Avatar } from "@/components/avatar";
import { Menu } from "@/components/menu";
import { ThemedText } from "@/components/themed-text";
import { useDraft } from "@/features/chats/use-chats";
import type { Data } from "@/features/data/data";
import { pickEmoji } from "@/features/emoji/pick";
import { useEmoji } from "@/features/emoji/use-emoji";
import { ChosenTray } from "@/features/files/chosen-files";
import { type ChosenFiles, useChosenFiles } from "@/features/files/use-chosen";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, radius, spacing, type, useLargeText } from "@/theme";
import type { NamedPicture } from "@shared/compose";
import { format } from "@shared/format";
import { insertMention, matchPeople, mentionQuery, type Person } from "@shared/mentions";
import type { Message } from "@shared/messages";
import type { Outgoing } from "@shared/outgoing";

import type { Editing } from "./use-message-actions";
import { usePeople } from "./use-room";

/** Typing pauses this long before the text is kept on the device. */
const KEEP_MS = 400;
const SEND = 34;

const shape = { borderRadius: MIN_TOUCH / 2, borderCurve: "continuous" } as const;

/** The system's glass where it exists, otherwise a raised surface. */
export function Surface({ children }: { children: ReactNode }) {
    return isLiquidGlassAvailable() ? (
        <GlassView isInteractive style={shape}>
            {children}
        </GlassView>
    ) : (
        <View
            style={[
                shape,
                {
                    backgroundColor: colors.raised,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.separator,
                },
            ]}
        >
            {children}
        </View>
    );
}

/** How many "@" there are: with each new one, the people of the chat are wanted. */
export const countSigns = (text: string) => text.split("@").length - 1;

type Write = (text: string, people: Person[], emoji: NamedPicture[]) => Promise<void>;

/**
 * The field of a chat or a thread. While a message is edited it takes the place of the new one,
 * whose text comes back afterwards.
 */
export function MessageField({
    data,
    channelId,
    draftKey,
    messages,
    placeholder,
    onSend,
    editing,
    onSave,
    onStopEditing,
}: {
    data: Data;
    channelId: string;
    /** The chat, or the message a thread is about. */
    draftKey: string;
    /** On the screen: their writers can be named without a connection. */
    messages: Message[];
    placeholder: string;
    onSend: Write;
    editing: Editing | null;
    onSave: Write;
    onStopEditing: () => void;
}) {
    const t = useMessages();
    const draft = useDraft(draftKey);
    const [signs, setSigns] = useState(() => countSigns(draft));
    const people = usePeople(channelId, messages, signs);
    const shared = { people, onSigns: setSigns };
    const chosen = useChosenFiles(data, draftKey);
    // For the picture of a GIF that waits in the field.
    useTestPress(
        "gif-chosen",
        () => void data.gifs("").then(({ gifs }) => gifs[0] && chosen.link(gifs[0]))
    );
    if (editing) {
        return (
            <Composer
                key={editing.message.id}
                {...shared}
                draft={editing.text}
                named={editing.people}
                pictures={editing.emoji}
                placeholder={t.chat.editing}
                onSend={onSave}
                refused={() => t.chat.notSaved}
                onCancel={onStopEditing}
            />
        );
    }
    return (
        <Composer
            key="new"
            {...shared}
            draft={draft}
            placeholder={placeholder}
            chosen={chosen}
            uriOf={data.outgoing.uri}
            onDraft={(text) => void data.chats.saveDraft(draftKey, text)}
            onSend={onSend}
        />
    );
}

const NOBODY: Person[] = [];
const NONE: NamedPicture[] = [];

/** Where a message or a comment is written. What is typed is kept, also when the app is closed. */
export function Composer({
    draft,
    named = NOBODY,
    pictures = NONE,
    chosen,
    uriOf,
    placeholder,
    short,
    people,
    onSigns,
    onDraft,
    onSend,
    refused,
    onCancel,
}: {
    draft: string;
    /** People the text names already. */
    named?: Person[];
    /** Team emoji the text has already: they keep their picture, also one the team removed. */
    pictures?: NamedPicture[];
    /** Left out where only the text can be changed. */
    chosen?: ChosenFiles;
    uriOf?: Outgoing["uri"];
    placeholder: string;
    /** For large text, and what a screen reader calls the field. */
    short?: string;
    people: Person[];
    onSigns: (count: number) => void;
    /** Left out for a text that is not kept. */
    onDraft?: (text: string) => void;
    /** Rejects when it did not work. */
    onSend: Write;
    /**
     * What to say when it did not work. With this the text stays in the field until it did.
     * Without it the text leaves at once: then it is kept to be sent later.
     */
    refused?: (error: unknown) => { title: string; body: string };
    /** Only while a sent message is changed. */
    onCancel?: () => void;
}) {
    const t = useMessages();
    const name = short ?? t.chat.writeShort;
    const large = useLargeText();
    const { height } = useWindowDimensions();
    const { team } = useEmoji();
    const emojiName = useMessages().emoji.add;
    const gifName = useMessages().gif.add;
    const focused = useRef(false);
    const [text, setText] = useState(draft);
    const [cursor, setCursor] = useState(draft.length);
    /** Set for one moment, to put the cursor after a name in the middle of the text. */
    const [jump, setJump] = useState<number>();
    const [busy, setBusy] = useState(false);
    const kept = useRef({ text: draft, onDraft });
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    /** The people that were picked, the latest first: two can have the same name. */
    const picked = useRef<Person[]>(named);

    useEffect(() => {
        kept.current.onDraft = onDraft;
    }, [onDraft]);
    useEffect(
        () => () => {
            if (timer.current === undefined) return;
            clearTimeout(timer.current);
            kept.current.onDraft?.(kept.current.text);
        },
        []
    );
    // The same chat can be open twice; what was typed or sent there counts here too.
    useEffect(() => {
        if (timer.current !== undefined || draft === kept.current.text) return;
        kept.current.text = draft;
        setText(draft);
    }, [draft]);

    const change = (next: string) => {
        // The new place of the cursor is told a moment later.
        setCursor(Math.max(0, Math.min(next.length, cursor + next.length - text.length)));
        // Also when the system never told about the last jump: it had nothing to move.
        setJump(undefined);
        setText(next);
        onSigns(countSigns(next));
        kept.current.text = next;
        if (!onDraft) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            timer.current = undefined;
            kept.current.onDraft?.(next);
        }, KEEP_MS);
    };
    /** What is left after sending. At once: an app closed now must not come back with the rest. */
    const leave = (rest: string) => {
        change(rest);
        clearTimeout(timer.current);
        timer.current = undefined;
        kept.current.onDraft?.(rest);
    };
    const canSend = (text.trim() !== "" || !!chosen?.files.length) && !busy && !chosen?.arriving;
    const send = () => {
        if (!canSend) return;
        const written = onSend(text, [...picked.current, ...people], [...pictures, ...team]);
        if (refused) {
            setBusy(true);
            written.then(
                () => {
                    // An edited message closes the field itself.
                    if (onCancel || !here.current) return;
                    setBusy(false);
                    const now = kept.current.text;
                    leave(now.startsWith(text) ? now.slice(text.length).trimStart() : now);
                },
                (error: unknown) => {
                    setBusy(false);
                    const { title, body } = refused(error);
                    Alert.alert(title, body);
                }
            );
            return;
        }
        written.catch(() => {
            // Back in the field, with whatever was typed since.
            change([text, kept.current.text].filter(Boolean).join("\n"));
            Alert.alert(t.chat.notKept.title, t.chat.notKept.body);
        });
        leave("");
    };

    /** Where the text and the cursor are when the picker comes back. */
    const now = useRef({ text, cursor });
    useEffect(() => {
        now.current = { text, cursor };
    }, [text, cursor]);
    const insert = (value: string) => {
        const { text, cursor } = now.current;
        const next = cursor + value.length;
        change(text.slice(0, cursor) + value + text.slice(cursor));
        setCursor(next);
        setJump(next);
    };
    const addEmoji = async () => {
        const typing = focused.current;
        const value = await pickEmoji();
        if (!here.current) return;
        if (value) insert(value);
        // The keyboard comes back where it was.
        if (typing) field.current?.focus();
    };

    const addGif = async () => {
        const typing = focused.current;
        await chosen?.addGif();
        if (typing && here.current) field.current?.focus();
    };

    // Not awaited: the press is done when the picker is up, not when it is closed again.
    useTestPress("emoji", chosen ? () => void addEmoji() : null);
    useTestPress("gif", chosen ? () => void addGif() : null);
    useTestPress("write", () => {
        field.current?.focus();
        change("@");
    });

    const query = mentionQuery(text, cursor);
    const offered = query ? matchPeople(people, query.query) : [];
    const pick = (person: Person) => {
        const next = insertMention(text, cursor, person);
        picked.current = [person, ...picked.current];
        change(next.text);
        setCursor(next.cursor);
        setJump(next.cursor);
    };

    return (
        <View style={{ gap: spacing.sm }}>
            {offered.length ? <People people={offered} onPick={pick} /> : null}
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: spacing.sm }}>
                {chosen ? (
                    <Surface>
                        <AddFiles chosen={chosen} />
                    </Surface>
                ) : null}
                <View style={{ flex: 1 }}>
                    <Surface>
                        {chosen && uriOf ? <ChosenTray chosen={chosen} uriOf={uriOf} /> : null}
                        {onCancel ? (
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    paddingStart: 16,
                                }}
                            >
                                <ThemedText
                                    variant="footnote"
                                    style={{
                                        flex: 1,
                                        fontWeight: "600",
                                        color: colors.accentText,
                                    }}
                                >
                                    {t.chat.editing}
                                </ThemedText>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={t.chat.cancel}
                                    onPress={onCancel}
                                    style={({ pressed }) => [
                                        touch,
                                        { opacity: pressed ? 0.5 : 1 },
                                    ]}
                                >
                                    <SymbolView
                                        name="xmark"
                                        weight="semibold"
                                        tintColor={colors.textSecondary}
                                        size={15}
                                    />
                                </Pressable>
                            </View>
                        ) : null}
                        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                            <TextInput
                                ref={field}
                                value={text}
                                onChangeText={change}
                                selection={
                                    jump === undefined ? undefined : { start: jump, end: jump }
                                }
                                onSelectionChange={({ nativeEvent: { selection } }) => {
                                    setCursor(selection.end);
                                    setJump(undefined);
                                }}
                                multiline
                                onFocus={() => (focused.current = true)}
                                onBlur={() => (focused.current = false)}
                                autoFocus={!!onCancel}
                                placeholder={large ? name : placeholder}
                                placeholderTextColor={colors.textSecondary}
                                accessibilityLabel={onCancel ? t.chat.editing : name}
                                selectionColor={colors.accent}
                                style={[
                                    type.body.style,
                                    {
                                        flex: 1,
                                        minHeight: MIN_TOUCH,
                                        maxHeight: height * 0.3,
                                        paddingTop: onCancel ? 0 : 11,
                                        paddingBottom: 11,
                                        paddingStart: 16,
                                        writingDirection: "auto",
                                    },
                                ]}
                            />
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={emojiName}
                                onPress={() => void addEmoji()}
                                style={({ pressed }) => [touch, { opacity: pressed ? 0.5 : 1 }]}
                            >
                                <SymbolView
                                    name="face.smiling"
                                    tintColor={colors.textSecondary}
                                    size={22}
                                />
                            </Pressable>
                            {/* Gives its room to the text once there is some; "+" has it too. */}
                            {chosen && !text ? (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={gifName}
                                    onPress={() => void addGif()}
                                    style={({ pressed }) => [
                                        touch,
                                        { opacity: pressed ? 0.5 : 1 },
                                    ]}
                                >
                                    <GifMark />
                                </Pressable>
                            ) : null}
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={onCancel ? t.chat.save : t.chat.send}
                                accessibilityState={{ disabled: !canSend, busy }}
                                disabled={!canSend}
                                onPress={send}
                                style={touch}
                            >
                                {({ pressed }) => (
                                    <View
                                        style={{
                                            width: SEND,
                                            height: SEND,
                                            borderRadius: SEND / 2,
                                            alignItems: "center",
                                            justifyContent: "center",
                                            backgroundColor: canSend
                                                ? colors.accent
                                                : colors.fill2,
                                            opacity: pressed ? 0.7 : 1,
                                        }}
                                    >
                                        <SymbolView
                                            name={onCancel ? "checkmark" : "arrow.up"}
                                            weight="semibold"
                                            tintColor={
                                                canSend ? colors.onAccent : colors.textTertiary
                                            }
                                            size={18}
                                        />
                                    </View>
                                )}
                            </Pressable>
                        </View>
                    </Surface>
                </View>
            </View>
        </View>
    );
}

/** The way to photos, the camera and files. */
function AddFiles({ chosen: { choices, full } }: { chosen: ChosenFiles }) {
    const label = useMessages().file.add.title;
    const plus = <SymbolView name="plus" weight="medium" tintColor={colors.text} size={20} />;
    const look = (pressed: boolean) => [touch, { opacity: pressed ? 0.5 : 1 }];
    return full ? (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={full}
            style={({ pressed }) => look(pressed)}
        >
            {plus}
        </Pressable>
    ) : (
        <Menu label={label} items={choices} testPress="choose-files">
            {(pressed) => <View style={look(pressed)}>{plus}</View>}
        </Menu>
    );
}

const touch = {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
} as const;

/** The word in a frame: the system has no symbol for it. */
function GifMark() {
    return (
        <View
            style={{
                paddingHorizontal: 3,
                height: 19,
                justifyContent: "center",
                borderRadius: 5,
                borderWidth: 1.5,
                borderColor: colors.textSecondary,
            }}
        >
            {/* A mark like the symbols beside it, so it keeps its size. */}
            <Text
                allowFontScaling={false}
                style={{ fontSize: 11, fontWeight: "800", color: colors.textSecondary }}
            >
                GIF
            </Text>
        </View>
    );
}

/** Who can be named, over the field while a name is typed. */
function People({ people, onPick }: { people: Person[]; onPick: (person: Person) => void }) {
    const t = useMessages();
    const { height } = useWindowDimensions();
    return (
        <View
            style={{
                maxHeight: height * 0.25,
                overflow: "hidden",
                borderRadius: radius.group,
                borderCurve: "continuous",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                backgroundColor: colors.raised,
            }}
        >
            <ScrollView
                // The keyboard stays, and one tap is enough.
                keyboardShouldPersistTaps="always"
                contentContainerStyle={{ paddingVertical: spacing.xs }}
            >
                {people.slice(0, 20).map((person) => (
                    <Pressable
                        key={person.userId}
                        accessibilityRole="button"
                        accessibilityLabel={format(t.chat.mention, { name: person.name })}
                        onPress={() => onPick(person)}
                        style={({ pressed }) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            minHeight: MIN_TOUCH,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.xs,
                            backgroundColor: pressed ? colors.fill : undefined,
                        })}
                    >
                        <Avatar name={person.name} size={28} />
                        <ThemedText style={{ flexShrink: 1 }}>{person.name}</ThemedText>
                    </Pressable>
                ))}
            </ScrollView>
        </View>
    );
}
