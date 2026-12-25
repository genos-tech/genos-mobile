/** One note, in the editor of the web app, with everybody who writes in it at the same time. */
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";

import { MessageView } from "@/components/message-view";
import { GenosPage } from "@/features/web/genos-page";
import { useMessages } from "@/i18n";
import { isNoteKind } from "@shared/links";
import { notePage, type Reader } from "@shared/web-address";

export function NoteScreen() {
    const t = useMessages();
    const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
    const known = isNoteKind(kind) ? kind : null;
    const page = useCallback(
        (reader: Reader) => notePage(known ?? "personal", id, reader),
        [known, id]
    );
    return (
        <>
            {/* The note says its own title. */}
            <Stack.Screen options={{ title: "" }} />
            {known ? (
                <GenosPage page={page} />
            ) : (
                <MessageView title={t.notFound.title} body={t.notFound.body} />
            )}
        </>
    );
}
