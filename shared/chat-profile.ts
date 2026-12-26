/**
 * What a chat is and who is in it, for its page. The device keeps what was last seen, so the page
 * also opens without a network. The server says more about each member, such as how to write to
 * them: only what the page shows is taken and kept.
 */
import { type Api, ApiError } from "./api";
import { chatName, type RowWords } from "./chat-row";
import { type Chat, ChatKind } from "./chats";

export interface ChatMember {
    userId: string;
    name: string;
    picture: string;
    /** Of a chat shared with another team: they can read and not write. */
    readOnly: boolean;
}

export interface ChatProfile {
    kind: number;
    /** Its own name; empty where it is called after its people. */
    title: string;
    picture: string;
    projectId: number | null;
    /** The owner of a group; who started a chat of several people. */
    ownerId: string;
    isPrivate: boolean;
    description: string;
    /** The team that shares it with this one. */
    hostTeam: string;
    /** People of another team are in it. */
    external: boolean;
    archived: boolean;
    created: number | null;
    /** Who a direct chat is with. */
    partner: { userId: string; name: string; picture: string } | null;
    /** The owner first, then by name. Null while it is not known. */
    members: ChatMember[] | null;
}

export interface ChatProfileStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** "gone": it is deleted, or this person is no longer in it. */
export type ChatProfileAnswer = ChatProfile | "gone";

/** What the device keeps of a chat besides its messages. It goes when the chat goes. */
export const chatMarks = {
    profile: (channelId: string) => `chat-profile:${channelId}`,
    /** After how many days the person's plan hides messages of it; empty when it hides none. */
    history: (channelId: string) => `chat-history:${channelId}`,
    /** The messages pinned in it for everyone. */
    pins: (channelId: string) => `chat-pins:${channelId}`,
};
export const marksOf = (channelId: string) =>
    Object.values(chatMarks).map((keyOf) => keyOf(channelId));

type Raw = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rowOf = (value: unknown): Raw | null =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;

function readMember(value: unknown): ChatMember | [] {
    const row = rowOf(value);
    const user = rowOf(row?.user);
    const userId = text(row?.userId) || text(user?.userId);
    if (!userId) return [];
    return {
        userId,
        name: text(user?.userName),
        picture: text(user?.avatarImgPath),
        readOnly: row?.memberRole === "viewer",
    };
}

/**
 * `channel` can also be a row of the chat list: then who is in it is not known yet. The answer
 * about one chat names the team it belongs to, also to that team itself, which is `teamId`.
 */
export function readChatProfile(channel: Raw, members?: unknown, teamId?: string): ChatProfile {
    const ownerId = text(channel.ownerId);
    const partner = channel.kind === ChatKind.direct ? rowOf(channel.dmPartner) : null;
    const rank = (one: ChatMember) => (one.userId === ownerId ? 0 : 1);
    return {
        kind: Number(channel.kind),
        title: text(channel.title),
        picture: text(channel.profileImageUrl),
        projectId: typeof channel.projectId === "number" ? channel.projectId : null,
        ownerId,
        isPrivate: channel.isPrivate === true,
        description: text(channel.description).trim(),
        hostTeam: teamId && channel.teamId === teamId ? "" : text(channel.hostTeamName),
        external: channel.isExternal === true,
        archived: channel.archived === true,
        created: Date.parse(text(channel.tsCreated)) || null,
        partner: partner && {
            userId: text(partner.userId),
            name: text(partner.userName),
            picture: text(partner.avatarImgPath),
        },
        members: Array.isArray(members)
            ? members
                  .flatMap(readMember)
                  .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
            : null,
    };
}

/** The name as the chat list says it. */
export function profileName(
    { kind, title, partner, members }: ChatProfile,
    userId: string,
    words: Pick<RowWords, "self" | "unnamed">
): string {
    const named = {
        kind,
        title,
        dmPartner: partner && { userId: partner.userId, userName: partner.name },
        members: members?.map((one) => ({ userId: one.userId, user: { userName: one.name } })),
    };
    return chatName(named as unknown as Chat, userId, words);
}

const CHANGES = ["channel.updated", "channel.member_added", "channel.member_removed"];

export type ChatProfiles = ReturnType<typeof createChatProfiles>;

export function createChatProfiles(options: {
    store: ChatProfileStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    /** Whether the chat is in the list, which has no chat of an archived project. */
    listed: (channelId: string) => boolean;
}) {
    const { store, api, teamId, listed } = options;
    const listeners = new Set<(channelId: string | null) => void>();

    /** The chat of an archived project says nothing of it: only the project does. */
    async function projectArchived(from: Api, id: number): Promise<boolean> {
        const project = await from.get<Raw | null>("/api/v2/project/profile/", {
            team_id: teamId,
            project_id: String(id),
        });
        return project?.archived === true;
    }

    return {
        /** Called with the id of a chat that is no longer as it was read; null: it can be any. */
        onChange(listener: (channelId: string | null) => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        onEvent(name: string, payload: unknown) {
            if (!CHANGES.includes(name)) return;
            const event = rowOf(payload);
            const id = text(event?.channelId) || text(event?.id);
            if (id) listeners.forEach((listener) => listener(id));
        },

        /** What changed without a connection was not heard of. */
        onConnected: () => listeners.forEach((listener) => listener(null)),

        /** What was kept the last time it was read. */
        async kept(channelId: string): Promise<ChatProfile | null> {
            const kept = await store.mark(chatMarks.profile(channelId));
            return kept ? (JSON.parse(kept) as ChatProfile | null) : null;
        },

        /** Null in a build with no servers; fails as any request does. */
        async load(channelId: string): Promise<ChatProfileAnswer | null> {
            if (!api) return null;
            const key = chatMarks.profile(channelId);
            let profile: ChatProfile;
            try {
                const answer = await api.get<{ channel?: unknown; members?: unknown } | null>(
                    `/api/v3/channels/${encodeURIComponent(channelId)}/`
                );
                const channel = rowOf(answer?.channel);
                if (!channel || !Array.isArray(answer?.members)) throw new ApiError("server");
                profile = readChatProfile(channel, answer.members, teamId);
                if (profile.projectId !== null && !profile.archived && !listed(channelId)) {
                    profile.archived = await projectArchived(api, profile.projectId);
                }
            } catch (error) {
                // Only the server's own no, not one from something between the app and it.
                const refused =
                    error instanceof ApiError &&
                    error.fromApi &&
                    (error.kind === "not-found" || error.kind === "forbidden");
                if (!refused) throw error;
                // What this person may no longer see is not kept.
                await store.setMark(key, "null");
                return "gone";
            }
            await store.setMark(key, JSON.stringify(profile));
            return profile;
        },

        /** After how many days this person's plan hides messages of it, if it hides any. */
        async hiddenAfter(channelId: string): Promise<number | null> {
            return Number(await store.mark(chatMarks.history(channelId))) || null;
        },
    };
}
