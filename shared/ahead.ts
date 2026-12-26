/**
 * What is worth having before it is first opened, fetched once the app is up to date: the chats
 * that are not on the device yet, newest first. One at a time, so what the person asks for is not
 * kept waiting behind it. What is here already is left to the rounds that keep it right.
 */

/** As many chats as are fetched before they are opened, in the order of the list. */
export const MOST_CHATS = 100;
/** After this many in a row that did not come, the rest wait for the next connection. */
const MOST_MISSES = 3;

export interface AheadOptions {
    /** The chat list as it is now, in its order. */
    chats: () => { id: string }[];
    store: { cursor(channelId: string, timeline: "threads"): Promise<string | null> };
    /** Fetches a chat. Whether that worked. */
    catchUp: (channelId: string) => Promise<boolean>;
    onError?: (error: unknown) => void;
}

export type Ahead = ReturnType<typeof createAhead>;

export function createAhead(options: AheadOptions) {
    const { chats, store, catchUp, onError = () => {} } = options;
    let running: Promise<void> | null = null;
    let stopped = false;

    async function fetchChats() {
        let misses = 0;
        for (const { id } of chats().slice(0, MOST_CHATS)) {
            if (stopped || misses >= MOST_MISSES) return;
            // The replies are fetched last: with their mark, all of the chat is here.
            if ((await store.cursor(id, "threads")) !== null) continue;
            misses = (await catchUp(id)) ? 0 : misses + 1;
        }
    }

    return {
        /** Never rejects. */
        run(): Promise<void> {
            running ??= fetchChats()
                .catch(onError)
                .finally(() => {
                    running = null;
                });
            return running;
        },

        stop() {
            stopped = true;
        },
    };
}
