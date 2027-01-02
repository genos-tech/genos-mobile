/** One thing the search lists that is not a chat or a message. */
import { type Href, router } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { openScreen } from "@/features/links/open-address";
import { StatusIcon, statusWord } from "@/features/tasks/status";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, icons, spacing, useIconScale, useLargeText } from "@/theme";
import type { Found } from "@shared/find";
import type { Part } from "@shared/search";

/** As wide as a picture of a chat, so that the words of all rows begin at one line. */
const LEADING = 48;
const ICON = 24;
const GAP = 12;

function open(found: Found): void {
    switch (found.kind) {
        case "chat":
            return router.push(`/chat/${found.id}`);
        case "thread":
            return router.push(`/chat/${found.id}/thread/${found.rootId}`);
        case "task":
            return router.push(`/task/${found.id}`);
        case "note":
            return openScreen({ screen: "note", id: found.id, kind: found.noteKind });
        case "folder":
            return router.push(`/notes/${found.section}?folder=${found.id}` as Href);
        case "todo":
            return openScreen({ screen: "todo", id: found.id });
        case "project":
            return router.push(`/project/${found.id}`);
    }
}

const SYMBOLS: Partial<Record<Found["kind"], SymbolViewProps["name"]>> = {
    note: "note.text",
    folder: "folder",
    thread: "arrowshape.turn.up.backward",
    chat: "bubble.left",
};

/** An empty circle says "not done": not for one whose state is not known. */
const todoSymbol = (done: boolean | null) =>
    done === null ? "checklist" : done ? "checkmark.circle.fill" : "circle";

/** `chat`: the name of the chat that a thread is in. */
export const FoundRow = memo(function FoundRow({
    found,
    chat,
    today,
    times,
}: {
    found: Found;
    chat?: string;
    /** Any moment of the current day. */
    today: number;
    times: Times;
}) {
    const t = useMessages();
    const large = useLargeText();
    const scale = useIconScale();
    const spokenOf = useSpokenEmoji();

    let title = "";
    let below: (string | false | undefined)[] = [];
    let line: Part[] | undefined;
    let kind = "";
    switch (found.kind) {
        case "task":
            title = found.title;
            below = [found.displayId, found.project, found.milestone && t.tasks.milestone];
            line = found.line;
            kind = found.status ? statusWord(found.status, t) : t.find.kinds.task;
            break;
        case "note":
            title = found.title || t.notes.untitled;
            below = [found.place];
            line = found.line;
            kind = t.find.kinds.note;
            break;
        case "folder":
            title = found.title;
            below = [t.notes.sections[found.section]];
            kind = t.find.kinds.folder;
            break;
        case "todo": {
            const at = noonOf(found.day);
            title = found.title || t.todos.untitled;
            below = [
                at > today ? times.coming(at, today) : times.short(at, today),
                !!found.done && t.find.done,
            ];
            line = found.line;
            kind = t.find.kinds.todo;
            break;
        }
        case "project":
            title = found.title;
            kind = t.find.kinds.project;
            below = [kind];
            break;
        case "thread":
            title = chat ?? "";
            below = [t.search.inThread];
            break;
        default:
            title = chat ?? "";
    }
    const second = below.filter(Boolean).join(" · ");
    const words = line?.map((part) => part.text).join("");
    const done =
        (found.kind === "todo" && !!found.done) ||
        (found.kind === "task" && (found.status === "Closed" || found.status === "Rejected"));
    const size = ICON * scale;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenOf([title, kind, second, words].filter(Boolean).join(". "))}
            onPress={() => open(found)}
            style={({ pressed }) => ({
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : GAP,
                paddingStart: spacing.md,
                paddingTop: GAP,
                backgroundColor: pressed ? colors.fill : colors.background,
            })}
        >
            <View
                style={{
                    width: large ? undefined : LEADING,
                    // A title alone is centered over the room below it, and so is its icon.
                    height: large || second || line ? undefined : LEADING - GAP,
                    justifyContent: "center",
                    alignItems: large ? "flex-start" : "center",
                    // Centered on the words, not on the words and the room under them.
                    paddingBottom: !large && (second || line) ? GAP : 0,
                }}
            >
                {found.kind === "project" ? (
                    <Avatar
                        name={title}
                        kind="project"
                        size={LEADING}
                        projectId={Number(found.id)}
                    />
                ) : found.kind === "task" && found.status ? (
                    <StatusIcon status={found.status} size={size} />
                ) : (
                    <SymbolView
                        name={
                            found.kind === "todo"
                                ? todoSymbol(found.done)
                                : (SYMBOLS[found.kind] ?? icons.task)
                        }
                        tintColor={colors.textSecondary}
                        size={size}
                    />
                )}
            </View>
            <View
                style={{
                    flex: large ? undefined : 1,
                    minHeight: LEADING,
                    justifyContent: "center",
                    gap: 2,
                    paddingBottom: GAP,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <ThemedText
                    numberOfLines={large ? undefined : 2}
                    style={{
                        fontWeight: "500",
                        color: done ? colors.textSecondary : colors.text,
                    }}
                >
                    {title}
                </ThemedText>
                {second ? (
                    <ThemedText
                        variant="footnote"
                        numberOfLines={large ? undefined : 1}
                        style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}
                    >
                        {second}
                    </ThemedText>
                ) : null}
                {line ? (
                    <EmojiText
                        variant="secondary"
                        numberOfLines={large ? undefined : 2}
                        text={line.map((part) => ({
                            text: part.text,
                            ...(part.found && {
                                style: { fontWeight: "700" as const, color: colors.text },
                            }),
                        }))}
                    />
                ) : null}
            </View>
        </Pressable>
    );
});
