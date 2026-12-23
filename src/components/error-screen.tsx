import { useEffect } from "react";

import { useMessages } from "@/i18n";
import { log } from "@/platform/log";

import { Button } from "./button";
import { MessageView } from "./message-view";

/**
 * Shown instead of a screen that threw. The error's text is not shown and not logged: it can
 * carry the person's own data.
 */
export function ErrorScreen({ error, retry }: { error: Error; retry: () => void }) {
    const t = useMessages();
    useEffect(() => {
        log.error("screen.failed", { name: error.name });
    }, [error]);
    return (
        <MessageView title={t.error.title} body={t.error.body}>
            <Button title={t.error.retry} onPress={retry} />
        </MessageView>
    );
}
