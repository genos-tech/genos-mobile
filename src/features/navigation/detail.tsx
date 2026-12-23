import { Stack, useLocalSearchParams } from "expo-router";

import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { format } from "@shared/format";

/** PLACEHOLDER for one chat, task or note: proves that navigation and links arrive here. */
export function Detail({ kind }: { kind: "chat" | "task" | "note" }) {
    const t = useMessages();
    const { id } = useLocalSearchParams<{ id: string }>();
    return (
        <>
            <Stack.Screen options={{ title: t.detail[kind] }} />
            <MessageView
                title={format(t.detail.reference, { id: String(id) })}
                body={t.placeholder.body}
            />
        </>
    );
}
