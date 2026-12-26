import { type Href, router } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { CardRow, type Place, ROW_START } from "@/components/rows";
import { spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { noonOf } from "@/features/capture/use-capture";
import { Peekable } from "@/features/peek/peekable";
import { openAddress, openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { TodoRepeat, TodoTag } from "@shared/todo-server";
import { titleParts, titleText } from "@shared/todo-list";
import { plainNotes, sourceOf } from "@shared/todo-notes";
import type { ShownTodo } from "@shared/todos";
import { VIA_APP_NAMES } from "@shared/via-app";

import { Check } from "./check";
import { sourceKind, TagDot, todoActions, type TodoActs } from "./use-todo-acts";
import type { Tick } from "./use-todos";

const ICON = 24;
/** A part of a to-do is moved in and has a smaller circle. */
const PART_ICON = 20;
const GAP = 12;
const ABOVE = 11;

/** One to-do in the list. Drawn again only when it, the day or the language changes. */
export const TodoLine = memo(function TodoLine({
    todo,
    part = false,
    showDay = false,
    tag,
    first,
    last,
    today,
    times,
    onTick,
    acts,
    testPress,
}: Place & {
    todo: ShownTodo;
    /** It stands under the to-do that it is a part of. */
    part?: boolean;
    /** The day it is for is not said by its heading. */
    showDay?: boolean;
    /** Not for a part: that has the tag of the whole. */
    tag?: TodoTag;
    today: number;
    times: Times;
    onTick: Tick;
    acts: TodoActs;
    testPress?: string;
}) {
    const t = useMessages();
    const scale = useIconScale();
    const { said } = t.todos;
    const { done } = todo;
    const size = (part ? PART_ICON : ICON) * scale;
    const inset = part ? ICON * scale + GAP : 0;
    const title = titleText(todo.title) || t.todos.untitled;
    const day = showDay ? times.short(noonOf(todo.day), today) : "";
    const coming =
        showDay && noonOf(todo.day) > today ? times.coming(noonOf(todo.day), today) : "";
    const reminder = todo.remindAt === null ? "" : times.ahead(todo.remindAt, today);
    const via =
        todo.app && !done ? format(t.inbox.words.said.via, { app: VIA_APP_NAMES[todo.app] }) : "";
    const source = sourceOf(todo.notes);
    const hasNotes = source ? plainNotes(source.rest) !== "" : !!todo.notes;
    const label = [
        title,
        done ? said.done : "",
        part ? said.part : "",
        coming || day,
        reminder && format(said.reminder, { time: reminder }),
        tag ? format(said.tag, { name: tag.name }) : "",
        source?.from ?? "",
        hasNotes ? said.notes : "",
        via,
        todo.refused ? t.todos.notSaved : todo.waits ? said.waits : "",
    ];
    const { leading, trailing, menu } = todoActions(t, todo, today, acts, onTick);
    const path = `/todo?id=${encodeURIComponent(todo.id)}`;
    const quiet = colors.textSecondary;
    const more = [
        todo.refused ? (
            <Meta
                key="refused"
                icon="exclamationmark.circle.fill"
                text={t.todos.notSaved}
                color={colors.danger}
            />
        ) : null,
        coming || day ? <Meta key="day" text={coming || day} /> : null,
        reminder ? <Meta key="reminder" icon="bell" text={reminder} /> : null,
        tag ? (
            <Meta
                key="tag"
                text={tag.name}
                before={<TagDot color={tag.color} size={9 * scale} />}
            />
        ) : null,
        source ? (
            <Pressable
                key="source"
                hitSlop={(MIN_TOUCH - 18) / 2}
                onPress={() => openScreen(source.link)}
                style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.5 : 1 })}
            >
                <Meta
                    icon={sourceKind(t, source).icon}
                    text={source.from}
                    color={done ? quiet : colors.accentText}
                />
            </Pressable>
        ) : null,
        hasNotes ? <Meta key="notes" icon="text.alignleft" /> : null,
        via && todo.app ? <ViaAppMark key="via" app={todo.app} spoken /> : null,
        todo.waits && !todo.refused ? <Meta key="waits" icon="clock" /> : null,
    ].filter((one) => one !== null);
    return (
        <CardRow
            first={first}
            last={last}
            indent={inset + size + GAP}
            label={label.filter(Boolean).join(". ")}
            around={(line) => (
                <Swipe leading={leading} trailing={trailing} testPress={testPress}>
                    <Peekable peek={null} path={path} actions={menu}>
                        {line}
                    </Peekable>
                </Swipe>
            )}
            spoken={spokenActions(...menu)}
            onPress={() => router.push(path as Href)}
            style={{ flexDirection: "row", minHeight: MIN_TOUCH }}
        >
            {/* The room beside the circle and above it belongs to it, so that a thumb hits it. */}
            <Check
                done={done}
                size={size}
                label={title}
                onPress={() => onTick(todo, !done)}
                style={{
                    marginStart: inset - ROW_START,
                    paddingStart: ROW_START,
                    paddingEnd: GAP,
                    paddingTop: part ? ABOVE + 1 : ABOVE,
                    paddingBottom: ABOVE,
                }}
            />
            <View style={{ flex: 1, gap: 4, paddingVertical: ABOVE, justifyContent: "center" }}>
                <ThemedText
                    variant={part ? "callout" : "body"}
                    style={{
                        color: done ? quiet : colors.text,
                        textDecorationLine: done ? "line-through" : "none",
                    }}
                >
                    {titleParts(todo.title).map(({ text, href }, index) =>
                        href ? (
                            <ThemedText
                                key={index}
                                variant={part ? "callout" : "body"}
                                onPress={() => openAddress(href)}
                                style={{ color: done ? quiet : colors.accentText }}
                            >
                                {text}
                            </ThemedText>
                        ) : (
                            text
                        )
                    )}
                    {todo.title ? null : t.todos.untitled}
                </ThemedText>
                {more.length ? (
                    <View
                        style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            columnGap: 10,
                            rowGap: 2,
                        }}
                    >
                        {more}
                    </View>
                ) : null}
            </View>
        </CardRow>
    );
});

/** One that comes again. A tap changes it. */
export function RepeatLine({
    repeat,
    next,
    today,
    times,
    onPress,
    first,
    last,
}: Place & {
    repeat: TodoRepeat;
    next: string;
    today: number;
    times: Times;
    onPress: () => void;
}) {
    const t = useMessages().todos;
    const scale = useIconScale();
    const title = titleText(repeat.title) || t.untitled;
    const text = format(t.repeats, { day: times.coming(noonOf(next), today) });
    return (
        <CardRow
            first={first}
            last={last}
            indent={ICON * scale + GAP}
            label={`${title}. ${text}`}
            onPress={onPress}
            style={{ flexDirection: "row", gap: GAP, paddingVertical: ABOVE }}
        >
            <View style={{ width: ICON * scale, alignItems: "center", paddingTop: 2 }}>
                <SymbolView name="repeat" tintColor={colors.textTertiary} size={18 * scale} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
                <ThemedText>{title}</ThemedText>
                <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                    {text}
                </ThemedText>
            </View>
        </CardRow>
    );
}

function Meta({
    icon,
    text,
    before,
    color = colors.textSecondary,
}: {
    icon?: SymbolViewProps["name"];
    text?: string;
    before?: ReactNode;
    color?: typeof colors.text;
}) {
    const scale = useIconScale();
    const large = useLargeText();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
            {icon ? <SymbolView name={icon} tintColor={color} size={14 * scale} /> : null}
            {before}
            {text ? (
                <ThemedText
                    variant="footnote"
                    numberOfLines={large ? undefined : 1}
                    style={{ color, flexShrink: 1, fontVariant: ["tabular-nums"] }}
                >
                    {text}
                </ThemedText>
            ) : null}
        </View>
    );
}
