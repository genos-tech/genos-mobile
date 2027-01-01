/**
 * The one bar of the note screen: the call, the star, and a "…" menu with what can be done with
 * the note. What the editor's page offers (comments, people, link, versions, tags, …) is in the
 * same bar, so that neither replaces the other.
 */
import { Stack } from "expo-router";

import { symbolOf } from "@/features/web/page-bar";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { Bar, BarItem } from "@shared/web-part";

import type { useNoteActions } from "./use-note-actions";

/** The page names an item after the part of it that added it: "…/deleteNote". */
const nameOf = ({ id }: BarItem) => id.slice(id.lastIndexOf("/") + 1);

export interface OwnButton {
    icon: React.ComponentProps<typeof Stack.Toolbar.Button>["icon"];
    label: string;
    run: () => void;
}

export function noteToolbar({
    bar,
    press,
    own,
    acts,
    words,
    more,
}: {
    bar: Bar | null;
    press: (id: string) => void;
    /** The screen's own buttons: a call that is on, the star. */
    own: (OwnButton | null)[];
    acts: ReturnType<typeof useNoteActions>;
    words: ReturnType<typeof useMessages>["notes"]["file"];
    more: string;
}) {
    const { rights } = acts;
    // What the app does itself is not offered a second time by the page.
    const ours = new Set([
        // A new note is made from the list.
        "newNote",
        ...(rights?.remove ? ["deleteNote", "forceDeleteNote"] : []),
        ...(rights?.move ? ["moveToFolder"] : []),
        ...(rights?.importBeside ? ["importMarkdown"] : []),
    ]);
    const tap = (item: BarItem) => () => {
        if (item.on !== undefined) haptics.selection();
        press(item.id);
    };
    const entry = (item: BarItem) => (
        <Stack.Toolbar.MenuAction
            key={item.id}
            icon={symbolOf(item)}
            isOn={item.on}
            destructive={item.danger}
            disabled={item.disabled}
            onPress={tap(item)}
        >
            {item.label}
        </Stack.Toolbar.MenuAction>
    );
    const theirs = (bar?.menu ?? []).map((section) =>
        section.filter((item) => !ours.has(nameOf(item)))
    );
    // Comments keep their button and count. Asking Genos goes into the menu, to leave room.
    const buttons = (bar?.buttons ?? []).filter((item) => nameOf(item) !== "ask");
    const asks = (bar?.buttons ?? []).filter((item) => nameOf(item) === "ask");
    const safe = [asks, ...theirs.map((section) => section.filter((item) => !item.danger))];
    const danger = theirs.flatMap((section) => section.filter((item) => item.danger));
    const mine = rights && (rights.move || rights.export || rights.importBeside);
    const any = mine || rights?.remove || danger.length || safe.some((one) => one.length);
    return (
        <Stack.Toolbar placement="right">
            {buttons.map((item) => (
                <Stack.Toolbar.Button
                    key={item.id}
                    icon={symbolOf(item) ?? "circle"}
                    accessibilityLabel={item.label}
                    disabled={item.disabled}
                    selected={item.on}
                    onPress={tap(item)}
                >
                    {item.badge ? (
                        <Stack.Toolbar.Badge>{String(item.badge)}</Stack.Toolbar.Badge>
                    ) : null}
                </Stack.Toolbar.Button>
            ))}
            {own.map((one) =>
                one ? (
                    <Stack.Toolbar.Button
                        key={one.label}
                        icon={one.icon}
                        accessibilityLabel={one.label}
                        onPress={one.run}
                    />
                ) : null
            )}
            {any ? (
                <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={more}>
                    {mine ? (
                        <Stack.Toolbar.Menu inline>
                            {rights.move ? (
                                <Stack.Toolbar.MenuAction icon="folder" onPress={acts.move}>
                                    {words.move}
                                </Stack.Toolbar.MenuAction>
                            ) : null}
                            {rights.export ? (
                                <Stack.Toolbar.MenuAction
                                    icon="square.and.arrow.up"
                                    onPress={acts.share}
                                >
                                    {words.share}
                                </Stack.Toolbar.MenuAction>
                            ) : null}
                            {rights.importBeside ? (
                                <Stack.Toolbar.MenuAction
                                    icon="square.and.arrow.down"
                                    disabled={acts.importing}
                                    onPress={acts.importBeside}
                                >
                                    {words.import}
                                </Stack.Toolbar.MenuAction>
                            ) : null}
                        </Stack.Toolbar.Menu>
                    ) : null}
                    {safe.map((section) =>
                        section.length ? (
                            <Stack.Toolbar.Menu key={section[0]!.id} inline>
                                {section.map(entry)}
                            </Stack.Toolbar.Menu>
                        ) : null
                    )}
                    {rights?.remove || danger.length ? (
                        <Stack.Toolbar.Menu inline>
                            {rights?.remove ? (
                                <Stack.Toolbar.MenuAction
                                    icon="trash"
                                    destructive
                                    onPress={acts.remove}
                                >
                                    {words.delete}
                                </Stack.Toolbar.MenuAction>
                            ) : null}
                            {danger.map(entry)}
                        </Stack.Toolbar.Menu>
                    ) : null}
                </Stack.Toolbar.Menu>
            ) : null}
        </Stack.Toolbar>
    );
}
