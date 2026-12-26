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
    /** The text came from an AI app's draft, which goes back into the field with it. */
    giveBackDraft: (field: string, draftId: string) => void;
    onError: (error: unknown) => void;
}

export function filtered(options: FilteredOptions) {
    const { refusals, draftOf, saveDraft, remove, giveBackDraft, onError } = options;
    return (message: Unsent, refusal: Refusal) => {
        const field = message.parentId ?? message.channelId;
        refusals.set(field, refusal);
        // Something newer is in the field, there are files, or it was also meant for the chat,
        // which a draft does not say: the message stays where it failed.
        if (draftOf(field) || message.attachments?.length || message.alsoInChannel) return;
        const content = editable(message.body as Message["body"], getMessages().chats.row.refs);
        if (!content) return;
        void saveDraft(field, content.text)
            .then(() => {
                // Before the message goes: a draft that is in none is taken for sent.
                if (message.draftId) giveBackDraft(field, message.draftId);
                return remove(message.correlationId);
            })
            .catch(onError);
    };
}
