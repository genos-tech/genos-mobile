import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { ChangingSymbol } from "@/components/moves";
import { CardRow, type Place, ROW_START } from "@/components/rows";
import { type RowAction, spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { openAddress } from "@/features/links/open-address";
import { type Messages, useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, icons, MIN_TOUCH, useIconScale } from "@/theme";
import { format } from "@shared/format";
import type { TodoTag } from "@shared/todo-server";
import { titleParts, titleText } from "@shared/todo-list";
import type { ShownTodo } from "@shared/todos";

import type { Tick } from "./use-todos";

const ICON = 24;
/** A part of a to-do is moved in and has a smaller circle. */
const PART_ICON = 20;
const GAP = 12;
const ABOVE = 11;

export const doneAction = (t: Messages, done: boolean, run: () => void): RowAction =>
    done
        ? {
              key: "reopen",
              title: t.swipe.reopen,
              icon: "arrow.uturn.backward",
              color: "accentText",
              run,
          }
        : { key: "done", title: t.swipe.done, icon: icons.done, color: "ok", run };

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
    const via = todo.app && !done ? format(t.inbox.words.said.via, { app: todo.app }) : "";
    const label = [
        title,
        done ? said.done : "",
        part ? said.part : "",
        coming || day,
        reminder && format(said.reminder, { time: reminder }),
        tag ? format(said.tag, { name: tag.name }) : "",
        todo.notes ? said.notes : "",
        via,
        todo.refused ? t.todos.notSaved : todo.waits ? said.waits : "",
    ];
    const act = doneAction(t, done, () => onTick(todo, !done, true));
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
                before={
                    <View
                        style={{
                            width: 9 * scale,
                            height: 9 * scale,
                            borderRadius: 9,
                            backgroundColor: tag.color || quiet,
                        }}
                    />
                }
            />
        ) : null,
        todo.notes ? <Meta key="notes" icon="text.alignleft" /> : null,
        via ? <Meta key="via" text={via} /> : null,
        todo.waits && !todo.refused ? <Meta key="waits" icon="clock" /> : null,
    ].filter((one) => one !== null);
    return (
        <CardRow
            first={first}
            last={last}
            indent={inset + size + GAP}
            label={label.filter(Boolean).join(". ")}
            around={(line) => <Swipe leading={[act]}>{line}</Swipe>}
            spoken={spokenActions(act)}
            style={{ flexDirection: "row", minHeight: MIN_TOUCH }}
        >
            {/* The room beside the circle and above it belongs to it, so that a thumb hits it. */}
            <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={title}
                accessibilityState={{ checked: done }}
                onPress={() => onTick(todo, !done)}
                style={({ pressed }) => ({
                    marginStart: inset - ROW_START,
                    paddingStart: ROW_START,
                    paddingEnd: GAP,
                    paddingTop: part ? ABOVE + 1 : ABOVE,
                    paddingBottom: ABOVE,
                    opacity: pressed ? 0.5 : 1,
                })}
            >
                <ChangingSymbol
                    name={done ? icons.doneFilled : "circle"}
                    tintColor={done ? colors.ok : colors.textTertiary}
                    size={size}
                />
            </Pressable>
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
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
            {icon ? <SymbolView name={icon} tintColor={color} size={14 * scale} /> : null}
            {before}
            {text ? (
                <ThemedText
                    variant="footnote"
                    numberOfLines={1}
                    style={{ color, flexShrink: 1, fontVariant: ["tabular-nums"] }}
                >
                    {text}
                </ThemedText>
            ) : null}
        </View>
    );
}
