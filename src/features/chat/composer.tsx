import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import {
    type ComponentRef,
    type ReactNode,
    useEffect,
    useEffectEvent,
    useMemo,
    useSyncExternalStore,
    useRef,
    useState,
} from "react";
import {
    Alert,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from "react-native";

import { Menu } from "@/components/menu";
import { Press } from "@/components/press";
import { SendButton } from "@/components/send-button";
import { ThemedText } from "@/components/themed-text";
import { useDraft } from "@/features/chats/use-chats";
import type { Data } from "@/features/data/data";
import { pickEmoji } from "@/features/emoji/pick";
import { useEmoji } from "@/features/emoji/use-emoji";
import { ChosenTray } from "@/features/files/chosen-files";
import { type ChosenFiles, useChosenFiles } from "@/features/files/use-chosen";
import { FilterLine, useFilterNotice, useRefusedLine } from "@/features/safety/filter-line";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { markCheck, testQuery } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing, type, useLargeText } from "@/theme";
import { AI_APP_ID } from "@shared/ai-asks";
import type { ChatAsksStore } from "@shared/chat-asks";
import { compose, joinDrafts, type NamedPicture } from "@shared/compose";
import { insertMention, matchPeople, mentionQuery, type Person } from "@shared/mentions";
import type { Message } from "@shared/messages";
import { type Choice, groupPart, personPart } from "@shared/naming";
import type { Outgoing } from "@shared/outgoing";
import { draftPlain, sameBody } from "@shared/rich";

import { AppDraftCard, AppDraftSource } from "./app-draft";
import { Choices, useChoices } from "./choices";
import { COMPARED, EVERY_KIND, SAMPLE } from "./field-samples";
import { FormatBar } from "./format-bar";
import { type Formats, type Naming, NO_FORMATS, RichField, type RichHandle } from "./rich-field";
import { type AppDraftField, useAppDraft } from "./use-app-draft";
import type { Editing } from "./use-message-actions";
import { usePeople } from "./use-room";

/** Typing pauses this long before the text is kept on the device. */
const KEEP_MS = 400;
/** Nobody has read a text that was put in the field this short a time ago. */
const UNSEEN_MS = 600;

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

type Write = (
    text: string,
    people: Person[],
    emoji: NamedPicture[],
    /** A reply that is to stand in the chat as well. */
    alsoInChat?: boolean
) => Promise<void>;

/** Does the "@" list of this chat offer "AI app"? Asked once somebody types "@". */
function useAskable(store: ChatAsksStore, channelId: string, signs: number): boolean {
    const supported = useSyncExternalStore(store.subscribe, () => store.get(channelId).supported);
    useEffect(() => {
        if (signs) void store.load(channelId);
    }, [store, channelId, signs]);
    return supported;
}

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
    reply,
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
    /** A thread of a chat that replies can also be sent to. */
    reply?: boolean;
}) {
    const t = useMessages();
    const draft = useDraft(draftKey);
    const [signs, setSigns] = useState(() => countSigns(draft));
    const members = usePeople(channelId, messages, signs);
    const askable = useAskable(data.chatAsks, channelId, signs);
    const { name: aiName, chatHint } = t.tasks.aiAsk;
    const people = useMemo(
        () =>
            askable
                ? [{ userId: AI_APP_ID, name: aiName, detail: chatHint }, ...members]
                : members,
        [askable, aiName, chatHint, members]
    );
    const shared = { people, onSigns: setSigns };
    const chosen = useChosenFiles(data, draftKey);
    const notice = useRefusedLine(data.refusals, draftKey);
    const appDraft = useAppDraft(data.appDrafts, draftKey);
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
                rich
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
            rich
            draft={draft}
            placeholder={placeholder}
            chosen={chosen}
            uriOf={data.outgoing.uri}
            onDraft={(text) => {
                // The text was taken out of the field: the line about it goes, too.
                if (!text) data.refusals?.clear(draftKey);
                void data.chats.saveDraft(draftKey, text);
            }}
            onSend={(...written) => {
                data.refusals?.clear(draftKey);
                return onSend(...written);
            }}
            notice={notice}
            appDraft={appDraft}
            reply={reply}
        />
    );
}

const NOBODY: Person[] = [];
const NONE: NamedPicture[] = [];

/** Where a message or a comment is written. What is typed is kept, also when the app is closed. */
export function Composer({
    rich,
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
    reply,
    notice,
    appDraft,
}: {
    /** With formatting: the chat's and a thread's field. */
    rich?: boolean;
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
    reply?: boolean;
    /** Why something sent from this field did not arrive: a line above it. */
    notice?: string | null;
    /** What an AI app wrote for this person to send from here. */
    appDraft?: AppDraftField | null;
}) {
    const t = useMessages();
    const name = short ?? t.chat.writeShort;
    const large = useLargeText();
    /** The buttons stand below the field then, so its words would reach the edge. */
    const paddingEnd = large ? spacing.md : undefined;
    const { height } = useWindowDimensions();
    const { team } = useEmoji();
    /** What the content filter said of the text that is still in the field. */
    const stopped = useFilterNotice(onCancel ? "saved" : "sent");
    const emojiName = useMessages().emoji.add;
    const gifName = useMessages().gif.add;
    const focused = useRef(false);
    const [text, setText] = useState(draft);
    const [cursor, setCursor] = useState(draft.length);
    /** Set for one moment, to put the cursor after a name in the middle of the text. */
    const [jump, setJump] = useState<number>();
    const [busy, setBusy] = useState(false);
    const formatted = useRef<RichHandle>(null);
    /** With formatting: the words alone, what is being named, and what holds at the cursor. */
    const [words, setWords] = useState(() => draftPlain(draft));
    const [naming, setNaming] = useState<Naming | null>(null);
    /** Off again after each send, as on the web. */
    const [alsoInChat, setAlsoInChat] = useState(false);
    const [formats, setFormats] = useState<Formats>(NO_FORMATS);
    const [choosing, setChoosing] = useState(false);
    /** Words are marked in the field. */
    const [selected, setSelected] = useState(false);
    /** The format signs are out: they wait behind "Aa" until they are asked for. */
    const [formatting, setFormatting] = useState(false);
    const [typing, setTyping] = useState(false);
    const reading = useRef(false);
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
        setWords(draftPlain(draft));
        formatted.current?.write(draft);
    }, [draft]);

    // The app was closed before the words were kept: what is typed now did not come from there.
    const isLeft = useEffectEvent(() => {
        if (appDraft?.state === "used" && !draftPlain(draft).trim()) appDraft.release();
    });
    useEffect(() => isLeft(), []);

    const keep = (next: string) => {
        const first = !kept.current.text;
        setText(next);
        kept.current.text = next;
        // At once: words typed into an emptied field are the person's own.
        if (appDraft?.state === "used" && !draftPlain(next).trim()) appDraft.release();
        if (!onDraft) return;
        clearTimeout(timer.current);
        // The first words of an empty field are kept at once, so that a message the content
        // filter gives back does not take their place.
        if (first && next) {
            timer.current = undefined;
            return kept.current.onDraft?.(next);
        }
        timer.current = setTimeout(() => {
            timer.current = undefined;
            kept.current.onDraft?.(next);
        }, KEEP_MS);
    };
    const change = (next: string) => {
        // The new place of the cursor is told a moment later.
        setCursor(Math.max(0, Math.min(next.length, cursor + next.length - text.length)));
        // Also when the system never told about the last jump: it had nothing to move.
        setJump(undefined);
        onSigns(countSigns(next));
        keep(next);
    };
    /** Puts a text in the field from here. The field with formatting has to be told. */
    const put = (next: string) => {
        change(next);
        if (!rich) return;
        setWords(draftPlain(next));
        setNaming(null);
        formatted.current?.write(next);
    };
    /** What is left after sending. At once: an app closed now must not come back with the rest. */
    const leave = (rest: string) => {
        put(rest);
        clearTimeout(timer.current);
        timer.current = undefined;
        kept.current.onDraft?.(rest);
    };
    const written = rich ? words : text;
    const canSend =
        (written.trim() !== "" || !!chosen?.files.length) && !busy && !chosen?.arriving;
    const deliver = (value: string) => {
        const sent = onSend(
            value,
            [...picked.current, ...people],
            [...pictures, ...team],
            reply && alsoInChat
        );
        setAlsoInChat(false);
        stopped.clear();
        if (refused) {
            setBusy(true);
            sent.then(
                () => {
                    // An edited message closes the field itself.
                    if (onCancel || !here.current) return;
                    setBusy(false);
                    const now = kept.current.text;
                    leave(now.startsWith(value) ? now.slice(value.length).trimStart() : now);
                },
                (error: unknown) => {
                    setBusy(false);
                    if (stopped.show(error)) return;
                    const { title, body } = refused(error);
                    Alert.alert(title, body);
                }
            );
            return;
        }
        sent.catch(() => {
            // Back in the field, with whatever was typed since.
            put(joinDrafts(value, kept.current.text, t.chats.row.refs));
            Alert.alert(t.chat.notKept.title, t.chat.notKept.body);
        });
        leave("");
    };
    /** When the words of an AI app came into the field. */
    const cameIn = useRef(-Infinity);
    /** Puts them in place of nothing, or under what is there. They are sent with "Send" only. */
    const putAppText = async () => {
        if (!appDraft || reading.current) return;
        reading.current = true;
        // Asked of the field itself, as before sending: typed words are never replaced.
        const now = await (formatted.current?.read() ?? Promise.reject()).catch(
            () => kept.current.text
        );
        reading.current = false;
        if (!here.current) return;
        cameIn.current = Date.now();
        appDraft.use();
        put(joinDrafts(draftPlain(now).trim() ? now : "", appDraft.text, t.chats.row.refs));
    };
    const send = () => {
        if (!canSend || reading.current) return;
        // The second tap of a double one, where "Use" was: the words were not even seen here yet.
        if (Date.now() - cameIn.current < UNSEEN_MS) return;
        if (!rich) return deliver(text);
        // Asked of the field itself: while a word is being converted it has not told yet.
        reading.current = true;
        void formatted.current
            ?.read()
            .then(deliver, () => {
                // Nothing left the field: the person can press again.
                if (here.current) Alert.alert(t.chat.notKept.title, t.chat.notKept.body);
            })
            .finally(() => (reading.current = false));
    };

    /** Where the text and the cursor are when the picker comes back. */
    const now = useRef({ text, cursor });
    useEffect(() => {
        now.current = { text, cursor };
    }, [text, cursor]);
    const insert = (value: string) => {
        if (rich) return formatted.current?.insert(value);
        const { text, cursor } = now.current;
        const next = cursor + value.length;
        change(text.slice(0, cursor) + value + text.slice(cursor));
        setCursor(next);
        setJump(next);
    };
    const focus = () => (rich ? formatted.current : field.current)?.focus();
    const addEmoji = async () => {
        const typing = focused.current;
        const value = await pickEmoji();
        if (!here.current) return;
        if (value) insert(value);
        // The keyboard comes back where it was.
        if (typing) focus();
    };

    const addGif = async () => {
        const typing = focused.current;
        await chosen?.addGif();
        if (typing && here.current) focus();
    };

    // Not awaited: the press is done when the picker is up, not when it is closed again.
    useTestPress("emoji", chosen ? () => void addEmoji() : null);
    useTestPress("gif", chosen ? () => void addGif() : null);
    useTestPress("write", () => {
        focus();
        if (rich) formatted.current?.begin("@");
        else change("@");
    });
    useTestPress(
        "write-at",
        rich
            ? () => {
                  focus();
                  formatted.current?.begin("@");
              }
            : null
    );
    useTestPress(
        "write-hash",
        rich
            ? () => {
                  focus();
                  formatted.current?.begin("#");
              }
            : null
    );
    // For the pictures of the field with formatting: a text that has some, and the colors.
    useTestPress(
        "write-rich",
        rich
            ? () => {
                  focus();
                  put(SAMPLE);
              }
            : null
    );
    // For the pictures that put the field next to the sent message (`test-chats.ts`). No keyboard,
    // so that both have room.
    useTestPress("formats", rich ? () => put(COMPARED[testQuery()] ?? COMPARED.mix!) : null);
    // The one thing only the real field can show: what it is handed, it gives back.
    const roundTrip = useRef(false);
    useTestPress(
        "round-trip",
        rich
            ? async () => {
                  focus();
                  put(EVERY_KIND);
                  await new Promise((done) => setTimeout(done, 1000));
                  const back = (await formatted.current?.read()) ?? "";
                  const [was, is] = [EVERY_KIND, back].map((one) => compose(one)?.body ?? []);
                  roundTrip.current = sameBody(was!, is!);
                  markCheck("genosRoundTrip", roundTrip.current ? "same" : back);
              }
            : null,
        () => roundTrip.current
    );
    useTestPress(
        "colors",
        rich
            ? async () => {
                  focus();
                  setFormatting(true);
                  put(COMPARED.marks!);
                  await new Promise((done) => setTimeout(done, 600));
                  formatted.current?.select(0, 4);
                  setChoosing(true);
              }
            : null
    );

    // The field with formatting names more than people; the plain one, people of the chat.
    const choices = useChoices(rich ? naming : null, people);
    const query = rich ? null : (mentionQuery(text, cursor)?.query ?? null);
    const offered: Choice[] = rich
        ? choices
        : query !== null
          ? matchPeople(people, query).map((person) => ({
                kind: "person",
                person,
                outside: false,
            }))
          : [];
    const pick = (choice: Choice) => {
        if (rich) {
            setNaming(null);
            return formatted.current?.name(
                choice.kind === "person"
                    ? personPart(choice.person)
                    : choice.kind === "group"
                      ? groupPart(choice.group)
                      : choice.part
            );
        }
        if (choice.kind !== "person") return;
        const { person } = choice;
        picked.current = [person, ...picked.current];
        const next = insertMention(text, cursor, person);
        change(next.text);
        setCursor(next.cursor);
        setJump(next.cursor);
    };

    return (
        <View style={{ gap: spacing.sm }}>
            {/* The names take its place while one is chosen: both would push the messages away. */}
            {appDraft && !offered.length && !(appDraft.state === "used" && written.trim()) ? (
                <AppDraftCard
                    field={appDraft}
                    hasText={written.trim() !== ""}
                    typing={typing}
                    onUse={() => void putAppText()}
                />
            ) : null}
            <FilterLine text={stopped.text ?? notice} />
            {offered.length ? <Choices choices={offered} onPick={pick} /> : null}
            {/* Only once there is something to send, and not while a name is being chosen. */}
            {reply && !offered.length && (written.trim() !== "" || !!chosen?.files.length) ? (
                <AlsoInChat
                    on={alsoInChat}
                    onPress={() => {
                        haptics.selection();
                        setAlsoInChat(!alsoInChat);
                    }}
                />
            ) : null}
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
                                <Press
                                    accessibilityRole="button"
                                    accessibilityLabel={t.chat.cancel}
                                    onPress={onCancel}
                                    style={touch}
                                >
                                    <SymbolView
                                        name="xmark"
                                        weight="semibold"
                                        tintColor={colors.textSecondary}
                                        size={15}
                                    />
                                </Press>
                            </View>
                        ) : null}
                        {appDraft?.state === "used" && written.trim() ? (
                            <AppDraftSource app={appDraft.draft.app} />
                        ) : null}
                        <View
                            // Large words need the whole width: the buttons go below them.
                            style={large ? null : { flexDirection: "row", alignItems: "flex-end" }}
                        >
                            {rich ? (
                                <RichField
                                    ref={formatted}
                                    draft={draft}
                                    people={[...named, ...people]}
                                    pictures={[...pictures, ...team]}
                                    placeholder={large ? name : placeholder}
                                    label={onCancel ? t.chat.editing : name}
                                    autoFocus={!!onCancel}
                                    style={{
                                        flex: large ? undefined : 1,
                                        minHeight: MIN_TOUCH,
                                        maxHeight: height * 0.3,
                                        paddingEnd,
                                        ...(onCancel && { paddingTop: 0 }),
                                    }}
                                    onText={(next) => {
                                        setWords(next);
                                        onSigns(countSigns(next));
                                    }}
                                    onDraft={(next) => {
                                        if (next !== kept.current.text) keep(next);
                                    }}
                                    onNaming={setNaming}
                                    onFormats={setFormats}
                                    onSelected={(next) => {
                                        setSelected(next);
                                        // The colors go with the words they were for.
                                        if (!next) setChoosing(false);
                                    }}
                                    onFocus={() => {
                                        focused.current = true;
                                        setTyping(true);
                                    }}
                                    onBlur={() => {
                                        focused.current = false;
                                        setTyping(false);
                                        setChoosing(false);
                                    }}
                                />
                            ) : (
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
                                            flex: large ? undefined : 1,
                                            minHeight: MIN_TOUCH,
                                            maxHeight: height * 0.3,
                                            paddingTop: onCancel ? 0 : 11,
                                            paddingBottom: 11,
                                            paddingStart: 16,
                                            paddingEnd,
                                            writingDirection: "auto",
                                        },
                                    ]}
                                />
                            )}
                            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                                <Press
                                    accessibilityRole="button"
                                    accessibilityLabel={emojiName}
                                    // Code takes words only.
                                    accessibilityState={{ disabled: formats.on.has("codeBlock") }}
                                    disabled={formats.on.has("codeBlock")}
                                    onPress={() => void addEmoji()}
                                    style={[
                                        touch,
                                        formats.on.has("codeBlock") && { opacity: 0.35 },
                                    ]}
                                >
                                    <SymbolView
                                        name="face.smiling"
                                        tintColor={colors.textSecondary}
                                        size={22}
                                    />
                                </Press>
                                {rich ? (
                                    <Press
                                        accessibilityRole="button"
                                        accessibilityLabel={t.format.bar}
                                        accessibilityState={{ expanded: formatting }}
                                        onPress={() => {
                                            setFormatting(!formatting);
                                            setChoosing(false);
                                            if (!focused.current) focus();
                                        }}
                                        style={touch}
                                    >
                                        <SymbolView
                                            name="textformat"
                                            // Also says that what is typed now has a format.
                                            tintColor={
                                                formatting || formats.on.size
                                                    ? colors.accentText
                                                    : colors.textSecondary
                                            }
                                            size={22}
                                        />
                                    </Press>
                                ) : null}
                                {/* Gives its room to the text once there is some; "+" has it too. */}
                                {chosen && !written ? (
                                    <Press
                                        accessibilityRole="button"
                                        accessibilityLabel={gifName}
                                        onPress={() => void addGif()}
                                        style={touch}
                                    >
                                        <GifMark />
                                    </Press>
                                ) : null}
                                <SendButton
                                    label={onCancel ? t.chat.save : t.chat.send}
                                    icon={onCancel ? "checkmark" : "arrow.up"}
                                    ready={canSend}
                                    busy={busy}
                                    onPress={send}
                                />
                            </View>
                        </View>
                    </Surface>
                </View>
            </View>
            {rich && typing && formatting ? (
                <Surface>
                    <FormatBar
                        formats={formats}
                        selected={selected}
                        choosing={choosing}
                        onToggle={(format) => formatted.current?.toggle(format)}
                        onColor={(of, color) => {
                            formatted.current?.color(of, color);
                            setChoosing(false);
                        }}
                        onChoosing={setChoosing}
                        onBegin={(sign) => formatted.current?.begin(sign)}
                    />
                </Surface>
            ) : null}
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

/** A box to tick above the reply: the chat then shows the reply too. */
function AlsoInChat({ on, onPress }: { on: boolean; onPress: () => void }) {
    const t = useMessages();
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={t.chat.alsoInChat}
            accessibilityState={{ checked: on }}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "flex-start",
                gap: spacing.sm,
                minHeight: MIN_TOUCH,
                paddingHorizontal: spacing.sm,
                opacity: pressed ? 0.5 : 1,
            })}
        >
            <SymbolView
                name={on ? "checkmark.square.fill" : "square"}
                tintColor={on ? colors.accentText : colors.textSecondary}
                size={20}
            />
            <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                {t.chat.alsoInChat}
            </ThemedText>
        </Pressable>
    );
}
