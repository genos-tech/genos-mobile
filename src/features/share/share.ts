/**
 * What another app shared, until the person has said where it goes. Nothing of it is sent by
 * itself: it goes into the field of a chat or into a new task, and is sent from there.
 */
import { useSyncExternalStore } from "react";

import type { Data } from "@/features/data/data";
import { addOriginals } from "@/features/files/add-originals";
import { session } from "@/features/session/session";
import { log } from "@/platform/log";
import { discard, keepPicked } from "@/platform/pick";
import { clearShared, type SharedIn, takeShared } from "@/platform/shared-in";
import type { RefWords } from "@shared/body";
import { joinDrafts } from "@shared/compose";

/** The key its files are chosen under while they are made ready for a task. */
const FOR_A_TASK = "share";

/** One share, and what lets go of its files. */
export interface Waiting {
    shared: SharedIn;
    release: () => void;
}

/** What waits for the person, the newest first: that is what they came with. */
let waiting: Waiting[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};
function set(next: Waiting[]) {
    waiting = next;
    listeners.forEach((listener) => listener());
}

export const useShared = (): Waiting | null =>
    useSyncExternalStore(subscribe, () => waiting[0] ?? null);

export const hasShared = () => waiting.length > 0;

let looking: Promise<void> = Promise.resolve();

/** Takes what was shared since. With nothing in hand, also what still waits from before. */
export function look(): Promise<void> {
    const mine = looking.then(async () => {
        const shared = await takeShared(waiting[0]?.shared.at ?? 0);
        // It stays on the phone while another team opens.
        if (shared) set([{ shared, release: keepPicked() }, ...waiting]);
    });
    looking = mine.catch(() => {});
    return mine;
}

/** For the pictures of the simulator check. */
export const setTestShare = (shared: SharedIn) => set([{ shared, release: () => {} }]);

/** From now on it belongs to who asked. False when it is somebody's already. */
function take(one: Waiting): boolean {
    if (!waiting.includes(one)) return false;
    set(waiting.filter((other) => other !== one));
    return true;
}

/** The person wants it nowhere. It is still in the app it came from. */
export function drop(one: Waiting): void {
    if (!take(one)) return;
    for (const { uri } of one.shared.files) {
        try {
            discard(uri);
        } catch (error) {
            log.warn("share.not_deleted", { name: (error as Error).name });
        }
    }
    one.release();
}

// Nothing that waits is for the next person. It runs at a sign-in too, so what was shared while
// nobody was signed in has to be shared again.
session.addWiper(async () => {
    [...waiting].forEach(drop);
    await clearShared();
});

const wordsOf = ({ text, link }: SharedIn) => [text, link].filter(Boolean).join("\n");

/**
 * Puts it into the field of a chat, after what was typed there. Its files come one by one, as
 * those that are picked there. Rejects when the phone could not keep the words.
 */
export async function putIntoChat(
    data: Data,
    one: Waiting,
    chatId: string,
    refs: RefWords
): Promise<void> {
    if (!take(one)) return;
    const { shared, release } = one;
    // Before anything is awaited: the chat opens with the room for them.
    const files = addOriginals(data.outgoing, chatId, shared.files, shared.missed).finally(
        release
    );
    files.catch((error: unknown) =>
        log.warn("share.files_failed", { name: (error as Error).name })
    );
    const words = wordsOf(shared);
    if (!words) return;
    const typed = data.chats.get().drafts[chatId] ?? "";
    await data.chats.saveDraft(chatId, joinDrafts(typed, words, refs));
}

const hostOf = (link: string) => /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(link)?.[1] ?? link;

/** What it is called, in a line or two, and what is said under that. */
export function aboutOf({ text, link, files }: SharedIn): { title: string; host: string } {
    const host = link && hostOf(link);
    if (text) return { title: text, host };
    if (link) return { title: link.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), host };
    return { title: files.length === 1 ? files[0]!.name : "", host };
}

/** A document has a name that says something. A photo's is a number. */
function titleFor(shared: SharedIn): string {
    const { title } = aboutOf(shared);
    if (shared.text || shared.link) return title;
    const [file, more] = shared.files;
    if (!file || more || /^(image|video)\//.test(file.mime)) return "";
    return file.name.replace(/\.[^.]*$/, "");
}

/** Makes it the draft of a new task in quick capture. What was half written there waits. */
export async function putIntoTask(data: Data, one: Waiting, linkWord: string): Promise<void> {
    if (!take(one)) return;
    const { shared, release } = one;
    const { outgoing, capture } = data;
    try {
        // What is left of a time the app was closed in the middle.
        for (const { id } of outgoing.chosen(FOR_A_TASK)) await outgoing.remove(FOR_A_TASK, id);
        await addOriginals(outgoing, FOR_A_TASK, shared.files, shared.missed);
        const chosen = outgoing.take(FOR_A_TASK);
        try {
            await capture.take({
                kind: "task",
                text: titleFor(shared),
                project: null,
                source: shared.link ? { href: shared.link, from: linkWord } : null,
                ...(chosen.files.length && { files: chosen.files }),
            });
        } finally {
            // In the sheet now, or on no way to it any more.
            await chosen.kept();
        }
    } finally {
        release();
    }
}
