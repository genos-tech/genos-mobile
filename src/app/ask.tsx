import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";

/** PLACEHOLDER for Ask Genos, which is pushed over the tab bar. */
export default function Ask() {
    const t = useMessages();
    return (
        <MessageView
            onLayout={() => markScreenOpened("ask")}
            title={t.placeholder.title}
            body={t.placeholder.body}
        />
    );
}
