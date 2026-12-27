/**
 * One note, in the editor of the web app, with everybody who writes in it at the same time. It
 * shows when the note is drawn in it, or the device's copy of the note in the same look, which the
 * editor's page draws while it loads. When the editor cannot show, or is very slow, the app's own
 * view of the copy is read instead (`note-copy.tsx`).
 */
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";

import { MessageView } from "@/components/message-view";
import { GenosPage } from "@/features/web/genos-page";
import { useOnCall } from "@/features/huddle/use-things";
import { useMessages } from "@/i18n";
import { noteThing } from "@shared/huddle-things";
import { isNoteKind, type NoteKind } from "@shared/links";
import { notePage, type Reader } from "@shared/web-address";

import { NoteCopyView } from "./note-copy";
import { useFreshFavorites, useNoteFavorites } from "./use-note-favorites";
import { useNoteCopy } from "./use-note-copy";

export function NoteScreen() {
    const t = useMessages();
    const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
    // The note says its own title, in the page.
    if (isNoteKind(kind)) return <Note key={`${kind}:${id}`} id={id} kind={kind} />;
    return (
        <>
            <Stack.Screen options={{ title: "" }} />
            <MessageView title={t.notFound.title} body={t.notFound.body} />
        </>
    );
}

function Note({ id, kind }: { id: string; kind: NoteKind }) {
    const page = useCallback((reader: Reader) => notePage(kind, id, reader), [kind, id]);
    const { copy, offline, gone, stored, edited } = useNoteCopy(kind, id);
    const t = useMessages().notes.folder;
    const favorites = useNoteFavorites();
    useFreshFavorites();
    const one = { kind: "note", id, noteKind: kind } as const;
    const on = favorites.has(one);
    const onCall = useOnCall(noteThing(kind, id));
    return (
        <>
            {!gone && (favorites.offers || onCall) ? (
                <Stack.Toolbar placement="right">
                    {onCall ? (
                        <Stack.Toolbar.Button
                            icon={onCall.icon}
                            accessibilityLabel={onCall.title}
                            onPress={onCall.run}
                        />
                    ) : null}
                    {favorites.offers ? (
                        <Stack.Toolbar.Button
                            icon={on ? "star.fill" : "star"}
                            accessibilityLabel={on ? t.unstar : t.star}
                            onPress={() => void favorites.set(one, !on)}
                        />
                    ) : null}
                </Stack.Toolbar>
            ) : null}
            <GenosPage
                page={page}
                title=""
                kept={
                    // A note the server does not give is not waited for: the page says why.
                    gone
                        ? undefined
                        : {
                              offline,
                              stored,
                              edited,
                              render: copy
                                  ? (cover) => <NoteCopyView copy={copy} {...cover} />
                                  : undefined,
                          }
                }
            />
        </>
    );
}
