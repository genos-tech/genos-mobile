import { Stack, useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    AppState,
    Pressable,
    StyleSheet,
    TextInput,
    View,
    useWindowDimensions,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { TakingShape } from "@/components/loading/taking-shape";
import { Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { MessageBody } from "@/features/chat/message-body";
import { openScreen } from "@/features/links/open-address";
import { retryData } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { markScreenOpened } from "@/platform/simulator-check";
import { useToday } from "@/platform/use-today";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, radius, spacing, type, useIconScale, useLargeText } from "@/theme";
import { readBody } from "@shared/body";
import { titleText } from "@shared/todo-list";
import { notesOf, plainNotes, sourceOf } from "@shared/todo-notes";
import { TODO_TITLE_LENGTH } from "@shared/todo-server";
import type { ShownTodo, Todos } from "@shared/todos";

import { Check } from "./check";
import { useText } from "./use-text";
import { TodoTagChip } from "./tag-chip";
import { sourceKind, todoActions, useTodoActs, sourceName } from "./use-todo-acts";
import { useTodoActions, useTodos } from "./use-todos";

const ICON = 28;
/** The height of one line of the title at the usual text size. */
const FIRST_LINE = 25;
const PART_ICON = 22;
const GAP = 12;

/** One to-do: its words, its notes and its parts. Everything is kept as it is typed. */
export function TodoScreen({ id }: { id: string }) {
    const t = useMessages().todos;
    const error = useMessages().error;
    const todos = useTodoActions();
    const { status, todos: all } = useTodos(true);
    const todo = todos?.find(id);
    /** What it was, for words that are typed while it is deleted somewhere else. */
    const [last, setLast] = useState(todo);
    if (todo && todo !== last) setLast(todo);
    /** Deleted here: the sheet keeps its words while it goes away. */
    const [closing, setClosing] = useState(false);
    /** Whether one that is not in the list is asked for, and what came of it. */
    const [search, setSearch] = useState<"under-way" | "gone" | "failed">("under-way");
    const missing = !todo && !last;
    useEffect(() => {
        if (!todos || !missing || search !== "under-way") return;
        let still = true;
        todos.look(id).then(
            (here) => still && !here && setSearch("gone"),
            () => still && setSearch("failed")
        );
        return () => {
            still = false;
        };
    }, [todos, missing, search, id]);
    const ready = Boolean(todo);
    useEffect(() => {
        if (ready) markScreenOpened("todo");
    }, [ready]);
    const shown = todo ?? (closing ? last : undefined);
    if (todos && shown) {
        const parts = all.filter(({ parentId }) => parentId === shown.id);
        return (
            <TodoSheet
                key={shown.key}
                todos={todos}
                todo={shown}
                parts={parts}
                onClosing={() => setClosing(true)}
            />
        );
    }
    // One that was never seen here can also be someone else's, or of another team.
    const gone = missing ? t.notHere : t.gone;
    const isOpening = todos ? missing && search === "under-way" : status === "loading";
    if (isOpening) return <TakingShape shape="sheet" />;
    return todos && search !== "failed" ? (
        <Message icon="checkmark.circle" title={gone.title} body={gone.body} />
    ) : (
        <Message icon="exclamationmark.circle" title={t.failed.title}>
            <Button
                title={error.retry}
                onPress={() => (todos ? setSearch("under-way") : retryData())}
            />
        </Message>
    );
}

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();
const byOrder = (a: ShownTodo, b: ShownTodo) =>
    a.order - b.order || (Number(a.id) || Infinity) - (Number(b.id) || Infinity) || 0;

function TodoSheet({
    todos,
    todo,
    parts,
    onClosing,
}: {
    todos: Todos;
    todo: ShownTodo;
    parts: ShownTodo[];
    onClosing: () => void;
}) {
    const all = useMessages();
    const t = all.todos;
    const insets = useSafeAreaInsets();
    const scale = useIconScale();
    const grown = Math.min(useWindowDimensions().fontScale, 2.5);
    const router = useRouter();
    const times = useTimes();
    const today = useToday();
    const acts = useTodoActs();
    const tag = todos.get().tags.find(({ id }) => id === todo.tagId);
    useTestPress("todo-pick-tag", () => acts.tag(todo));
    const { done, notes } = todo;
    const notKept = () => Alert.alert(t.notChanged.title, t.notChanged.notKept);

    const title = useText(todo.title, (text) => {
        const words = oneLine(text);
        // Without any words it keeps those that it had.
        if (words) todos.edit(todo.id, { title: words }, todo).catch(notKept);
    });
    const source = useMemo(() => sourceOf(notes), [notes]);
    const own = source ? source.rest : notes;
    const plain = useMemo(() => plainNotes(own), [own]);
    const written = useText(plain ?? "", (text) => {
        const now = todos.find(todo.id)?.notes ?? null;
        // Notes with a format came from the web meanwhile. Both stay: neither is written over.
        const made = sourceOf(now);
        const others = made ? made.rest : now;
        const above = others && plainNotes(others) === null ? others : [];
        const all = [...above, ...(notesOf(text) ?? []), ...(made ? [made.block] : [])];
        todos.edit(todo.id, { notes: all.length ? all : null }, todo).catch(notKept);
    });
    const blocks = useMemo(
        () => (plain === null ? readBody(own, all.chats.row.refs) : []),
        [plain, own, all]
    );
    /** What is typed for a new part, to be added now. */
    const addTypedRef = useRef(() => {});
    /** The way back of each that was ticked here: with its parts and its reminder. */
    const back = useRef(new Map<string, Promise<() => Promise<void>>>());
    const tick = (one: ShownTodo) => {
        if (one.done) {
            haptics.selection();
            const undo = back.current.get(one.key);
            back.current.delete(one.key);
            const opened = undo ? undo.then((run) => run()) : todos.tick(one.id, false);
            return void opened.catch(notKept);
        }
        haptics.success();
        // Before the tick, so that it is ticked with the other parts.
        if (one === todo) addTypedRef.current();
        const ticked = todos.tick(one.id, true);
        back.current.set(one.key, ticked);
        ticked.catch(() => {
            back.current.delete(one.key);
            notKept();
        });
    };
    const sorted = [...parts].sort(byOrder);
    const canAdd = todo.parentId === null && !done;

    const { menu } = todoActions(all, todo, today, acts, () => {});
    // What is a row or the circle here is not there twice.
    const more = menu.filter(({ key }) => ["task", "copy", "delete"].includes(key));

    return (
        <>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={all.tasks.more}>
                    {more.map(({ key, title: name, icon, destructive, run }) => (
                        <Stack.Toolbar.MenuAction
                            key={key}
                            icon={icon}
                            destructive={destructive}
                            onPress={() => {
                                if (destructive) {
                                    onClosing();
                                    router.back();
                                }
                                run();
                            }}
                        >
                            {name}
                        </Stack.Toolbar.MenuAction>
                    ))}
                </Stack.Toolbar.Menu>
            </Stack.Toolbar>
            <KeyboardAwareScrollView
                bottomOffset={spacing.lg}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                contentContainerStyle={{
                    gap: spacing.md,
                    paddingTop: spacing.xs,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                <View style={{ flexDirection: "row" }}>
                    <Check
                        done={done}
                        size={ICON * scale}
                        label={titleText(todo.title) || t.untitled}
                        onPress={() => tick(todo)}
                        style={{
                            minWidth: MIN_TOUCH,
                            minHeight: MIN_TOUCH,
                            paddingStart: spacing.md,
                            paddingEnd: GAP,
                            // On the middle of the first line, however large the words are.
                            paddingTop:
                                spacing.sm + Math.max(0, (FIRST_LINE * grown - ICON * scale) / 2),
                        }}
                    />
                    <TextInput
                        {...title}
                        multiline
                        scrollEnabled={false}
                        maxFontSizeMultiplier={2.5}
                        maxLength={TODO_TITLE_LENGTH}
                        returnKeyType="done"
                        submitBehavior="blurAndSubmit"
                        accessibilityLabel={t.words}
                        placeholder={t.untitled}
                        placeholderTextColor={colors.textTertiary}
                        selectionColor={colors.accent}
                        style={[
                            type.title3.style,
                            field,
                            {
                                paddingTop: spacing.sm + 1,
                                paddingEnd: spacing.md,
                                color: done ? colors.textSecondary : colors.text,
                                textDecorationLine: done ? "line-through" : "none",
                            },
                        ]}
                    />
                </View>
                {todo.refused ? (
                    <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
                        <Line icon="exclamationmark.circle.fill" text={t.refused} danger />
                        <Button
                            title={all.error.retry}
                            onSheet
                            onPress={() => void todos.retry(todo.id).catch(notKept)}
                        />
                    </View>
                ) : todo.waits ? (
                    <View style={{ paddingHorizontal: spacing.md }}>
                        <Line icon="clock" text={t.said.waits} />
                    </View>
                ) : null}
                <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
                    {plain === null ? (
                        <>
                            <MessageBody blocks={blocks} />
                            <ThemedText variant="footnote">{t.notesOnWeb}</ThemedText>
                        </>
                    ) : (
                        <TextInput
                            {...written}
                            multiline
                            scrollEnabled={false}
                            accessibilityLabel={t.notes}
                            placeholder={t.addNotes}
                            placeholderTextColor={colors.textTertiary}
                            selectionColor={colors.accent}
                            style={[type.body.style, field, { minHeight: MIN_TOUCH }]}
                        />
                    )}
                </View>
                {source ? (
                    <View style={group}>
                        <Choice
                            icon={sourceKind(all, source).icon}
                            name={sourceName(all, source)}
                            value={sourceKind(all, source).action}
                            opens
                            last
                            onPress={() => {
                                // The chat is under the sheet.
                                router.dismiss();
                                openScreen(source.link);
                            }}
                        />
                    </View>
                ) : null}
                {sorted.length || canAdd ? (
                    <View style={group}>
                        {sorted.map((part, index) => (
                            <Part
                                key={part.key}
                                todos={todos}
                                part={part}
                                last={index === sorted.length - 1 && !canAdd}
                                notKept={notKept}
                                onTick={() => tick(part)}
                            />
                        ))}
                        {canAdd ? (
                            <NewPart
                                todos={todos}
                                todo={todo}
                                notKept={notKept}
                                addTypedRef={addTypedRef}
                            />
                        ) : null}
                    </View>
                ) : null}
                {done || todo.parentId !== null ? null : (
                    <View style={group}>
                        <Choice
                            icon="calendar"
                            name={t.day}
                            // The same word as in the list, such as "Yesterday".
                            value={times[todo.day < dateOf(today) ? "short" : "coming"](
                                noonOf(todo.day),
                                today
                            )}
                            onPress={() => acts.another(todo)}
                        />
                        <Choice
                            icon="bell"
                            name={t.reminder}
                            value={
                                todo.remindAt === null
                                    ? t.noReminder
                                    : times.ahead(todo.remindAt, today)
                            }
                            onPress={() => acts.remind(todo)}
                        />
                        <Choice
                            icon="tag"
                            name={t.tag}
                            value={tag?.name ?? t.noTag}
                            shown={tag ? <TodoTagChip tag={tag} /> : null}
                            last
                            onPress={() => acts.tag(todo)}
                        />
                    </View>
                )}
            </KeyboardAwareScrollView>
        </>
    );
}

function Part({
    todos,
    part,
    last,
    notKept,
    onTick,
}: {
    todos: Todos;
    part: ShownTodo;
    last: boolean;
    notKept: () => void;
    onTick: () => void;
}) {
    const t = useMessages().todos;
    const scale = useIconScale();
    const title = useText(part.title, (text) => {
        const words = oneLine(text);
        if (words) todos.edit(part.id, { title: words }, part).catch(notKept);
    });
    return (
        <View style={{ flexDirection: "row" }}>
            <Check
                done={part.done}
                size={PART_ICON * scale}
                label={titleText(part.title) || t.untitled}
                onPress={onTick}
                style={partIcon}
            />
            <TextInput
                {...title}
                multiline
                scrollEnabled={false}
                maxLength={TODO_TITLE_LENGTH}
                returnKeyType="done"
                submitBehavior="blurAndSubmit"
                accessibilityLabel={t.said.part}
                selectionColor={colors.accent}
                style={[
                    type.body.style,
                    partField,
                    {
                        color: part.done ? colors.textSecondary : colors.text,
                        textDecorationLine: part.done ? "line-through" : "none",
                    },
                ]}
            />
            {last ? null : <Hairline />}
        </View>
    );
}

/** The return key keeps one and is ready for the next. */
function NewPart({
    todos,
    todo,
    notKept,
    addTypedRef,
}: {
    todos: Todos;
    todo: ShownTodo;
    notKept: () => void;
    addTypedRef: RefObject<() => void>;
}) {
    const t = useMessages().todos;
    const scale = useIconScale();
    const [text, setText] = useState("");
    const latest = useRef({ text, todo });
    useEffect(() => {
        latest.current = { text, todo };
    }, [text, todo]);
    const [add] = useState(() => () => {
        const { text: typed, todo: whole } = latest.current;
        const title = oneLine(typed);
        latest.current.text = "";
        if (title) todos.add({ title, day: whole.day, parentId: whole.id }).catch(notKept);
    });
    const [keep] = useState(() => () => {
        add();
        setText("");
    });
    // Also when the sheet is swiped away with words in the field, or the app is left.
    useEffect(() => {
        addTypedRef.current = keep;
        const listening = AppState.addEventListener("change", (state) => {
            if (state !== "active") keep();
        });
        return () => {
            listening.remove();
            addTypedRef.current = () => {};
            add();
        };
    }, [add, keep, addTypedRef]);
    return (
        <View style={{ flexDirection: "row" }}>
            <View style={partIcon}>
                <SymbolView name="plus" tintColor={colors.accentText} size={PART_ICON * scale} />
            </View>
            <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={keep}
                onBlur={keep}
                multiline
                scrollEnabled={false}
                maxLength={TODO_TITLE_LENGTH}
                returnKeyType={text.trim() ? "next" : "done"}
                submitBehavior={text.trim() ? "submit" : "blurAndSubmit"}
                accessibilityLabel={t.addPart}
                placeholder={t.addPart}
                placeholderTextColor={colors.textSecondary}
                selectionColor={colors.accent}
                style={[type.body.style, partField]}
            />
        </View>
    );
}

/** Something that is set, and a tap to set it to something else. */
function Choice({
    icon,
    name,
    value,
    shown,
    opens = false,
    last = false,
    onPress,
}: {
    icon: SymbolViewProps["name"];
    name: string;
    value: string;
    /** In place of the words of `value`. */
    shown?: ReactNode;
    /** It leads to another screen, and `value` says to what. */
    opens?: boolean;
    last?: boolean;
    onPress: () => void;
}) {
    const scale = useIconScale();
    const large = useLargeText();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${value}`}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: MIN_TOUCH,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.md,
                backgroundColor: pressed ? colors.fill2 : undefined,
            })}
        >
            <SymbolView name={icon} tintColor={colors.textSecondary} size={PART_ICON * scale} />
            <View
                style={{
                    flex: 1,
                    flexDirection: large ? "column" : "row",
                    justifyContent: "space-between",
                    columnGap: spacing.sm,
                }}
            >
                <ThemedText>{name}</ThemedText>
                <View
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}
                >
                    {shown ?? (
                        <ThemedText
                            style={{
                                flexShrink: 1,
                                color: opens ? colors.accentText : colors.textSecondary,
                            }}
                        >
                            {value}
                        </ThemedText>
                    )}
                </View>
            </View>
            {last ? null : <Hairline />}
        </Pressable>
    );
}

const Hairline = () => {
    const scale = useIconScale();
    return (
        <View
            style={{
                position: "absolute",
                bottom: 0,
                end: 0,
                start: spacing.md + PART_ICON * scale + GAP,
                height: StyleSheet.hairlineWidth,
                backgroundColor: colors.separator,
            }}
        />
    );
};

function Line({
    icon,
    text,
    danger = false,
}: {
    icon: "clock" | "exclamationmark.circle.fill";
    text: string;
    danger?: boolean;
}) {
    const color = danger ? colors.danger : colors.textSecondary;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <LineSymbol name={icon} tintColor={color} size={16} />
            <ThemedText variant="footnote" style={{ flexShrink: 1, fontWeight: "500", color }}>
                {text}
            </ThemedText>
        </View>
    );
}

const group = {
    marginHorizontal: spacing.md,
    borderRadius: radius.group,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: colors.sheetFill,
} as const;
const field = {
    flex: 1,
    padding: 0,
    color: colors.text,
    textAlignVertical: "top",
    writingDirection: "auto",
} as const;
const partIcon = {
    minHeight: MIN_TOUCH,
    paddingStart: spacing.md,
    paddingEnd: GAP,
    paddingTop: 11,
} as const;
const partField = { ...field, paddingTop: 11, paddingBottom: 11, paddingEnd: spacing.md } as const;
