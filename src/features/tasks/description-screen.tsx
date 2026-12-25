/**
 * The description of one task or milestone, in the editor of the web app, with everybody who writes
 * in it at the same time. What is typed is shared at once: there is nothing to save by hand.
 */
import { Stack } from "expo-router";
import { useCallback } from "react";

import { MessageView } from "@/components/message-view";
import { GenosPage } from "@/features/web/genos-page";
import { useMessages } from "@/i18n";
import { descriptionPage, type Reader } from "@shared/web-address";

export function DescriptionScreen({ id, projectId }: { id: string; projectId: number }) {
    const t = useMessages();
    const known = Number.isSafeInteger(projectId) && projectId > 0;
    const page = useCallback(
        (reader: Reader) => descriptionPage(projectId, id, reader),
        [projectId, id]
    );
    return (
        <>
            <Stack.Screen options={{ title: t.tasks.description }} />
            {known ? (
                <GenosPage page={page} />
            ) : (
                <MessageView title={t.notFound.title} body={t.notFound.body} />
            )}
        </>
    );
}
