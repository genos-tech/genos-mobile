import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";
import type { ChatProfile } from "@shared/chat-profile";

/** Where the message box is in a chat that is not archived. */
export function ReadOnly({ chat }: { chat: ChatProfile }) {
    const words = useMessages().chatPage;
    return (
        <ThemedText
            variant="secondary"
            style={{
                textAlign: "center",
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.md,
            }}
        >
            {chat.projectId === null ? words.readOnly : words.readOnlyProject}
        </ThemedText>
    );
}
