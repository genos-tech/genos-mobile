import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";

/** PLACEHOLDER for Ask Genos, which is pushed over the tab bar. */
export default function Ask() {
    const t = useMessages();
    return <MessageView title={t.placeholder.title} body={t.placeholder.body} />;
}
