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
import { noteToolbar } from "./note-menu";
import { useNoteActions } from "./use-note-actions";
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
    const messages = useMessages();
    const t = messages.notes.folder;
    // No rename here: the title at the top of the page is written in, and a name changed past the
    // page would be saved over with the one it holds.
    const acts = useNoteActions(kind, id);
    const favorites = useNoteFavorites();
    useFreshFavorites();
    const one = { kind: "note", id, noteKind: kind } as const;
    const on = favorites.has(one);
    const onCall = useOnCall(noteThing(kind, id));
    return (
        <>
            {acts.importing || acts.deleting ? (
                <Stack.Screen options={{ title: acts.importing ? t.making : messages.loading }} />
            ) : null}
            <GenosPage
                page={page}
                toolbar={(bar, press) =>
                    // A note the server does not give has nothing to act on.
                    gone
                        ? null
                        : noteToolbar({
                              bar,
                              press,
                              acts,
                              words: messages.notes.file,
                              more: messages.tasks.more,
                              own: [
                                  onCall
                                      ? { icon: onCall.icon, label: onCall.title, run: onCall.run }
                                      : null,
                                  favorites.offers
                                      ? {
                                            icon: on ? "star.fill" : "star",
                                            label: on ? t.unstar : t.star,
                                            run: () => void favorites.set(one, !on),
                                        }
                                      : null,
                              ],
                          })
                }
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
