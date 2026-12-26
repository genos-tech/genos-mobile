/** Who is named by a group such as "@design". The device keeps what was last read. */
import { type Api, ApiError } from "./api";

export interface MentionGroupsStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

export type MentionGroups = ReturnType<typeof createMentionGroups>;

export function createMentionGroups(options: {
    store: MentionGroupsStore;
    /** Null in a build with no servers. */
    api: Api | null;
}) {
    const { store, api } = options;
    const keyOf = (id: string) => `mention-group:${id}`;
    return {
        /** The ids of its people, as they were the last time. */
        async kept(id: string): Promise<string[] | null> {
            const kept = await store.mark(keyOf(id));
            return kept ? (JSON.parse(kept) as string[] | null) : null;
        },

        /** Null in a build with no servers. "gone": deleted, or not of a team of this person. */
        async load(id: string): Promise<string[] | "gone" | null> {
            if (!api) return null;
            let answer: { memberUserIds?: unknown } | null;
            try {
                answer = await api.get("/api/v2/mention-group/members/", { group_id: id });
            } catch (error) {
                // Only the server's own no, not one from something between the app and it.
                const refused =
                    error instanceof ApiError &&
                    error.fromApi &&
                    (error.kind === "not-found" || error.kind === "forbidden");
                if (!refused) throw error;
                await store.setMark(keyOf(id), "null");
                return "gone";
            }
            if (!Array.isArray(answer?.memberUserIds)) throw new ApiError("server");
            const people = answer.memberUserIds.filter(
                (one): one is string => typeof one === "string"
            );
            await store.setMark(keyOf(id), JSON.stringify(people));
            return people;
        },
    };
}
