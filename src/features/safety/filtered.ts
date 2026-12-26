/**
 * What happens when the content filter did not take something that was written in a chat: the text
 * goes back into its field, where it was, with the reason above it.
 */
import { getMessages } from "@/i18n";
import { editable } from "@shared/compose";
import type { Message, Unsent } from "@shared/messages";
import type { Refusal, Refusals } from "@shared/refusal";

export interface FilteredOptions {
    refusals: Refusals;
    draftOf: (field: string) => string;
    saveDraft: (field: string, text: string) => Promise<unknown>;
    remove: (correlationId: string) => Promise<unknown>;
    onError: (error: unknown) => void;
}

export function filtered(options: FilteredOptions) {
    const { refusals, draftOf, saveDraft, remove, onError } = options;
    return (message: Unsent, refusal: Refusal) => {
        const field = message.parentId ?? message.channelId;
        refusals.set(field, refusal);
        // Something newer is in the field, or there are files: the message stays where it failed.
        if (draftOf(field) || message.attachments?.length) return;
        const content = editable(message.body as Message["body"], getMessages().chats.row.refs);
        if (!content) return;
        void saveDraft(field, content.text)
            .then(() => remove(message.correlationId))
            .catch(onError);
    };
}
