import type { Data } from "@/features/data/data";
import { compose, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";

/** Writes what is in a field: its text, and what was chosen for it. Rejects when it is not kept. */
export async function writeMessage(
    data: Data | null,
    field: { key: string; channelId: string; parentId: string | null; alsoInChannel?: boolean },
    text: string,
    people: Person[],
    emoji: NamedPicture[] = []
): Promise<void> {
    if (!data?.sync) return;
    const { key, ...place } = field;
    const chosen = data.outgoing.take(key);
    const message = compose(text, people, emoji) ?? { body: [], bodyText: "" };
    if (!message.body.length && !chosen.files.length) return;
    try {
        await data.sync.write(
            { ...place, ...message, ...(chosen.files.length && { attachments: chosen.files }) },
            chosen.kept
        );
    } catch (error) {
        await chosen.putBack();
        throw error;
    }
}
