/**
 * Changing a group from its page: who may do what, as in the web app, and the requests for it. The
 * server decides.
 */
import { ApiError, type FileApi, type PatchApi } from "./api";
import type { ChatMember, ChatProfile } from "./chat-profile";
import { ChatKind } from "./chats";
import type { FormFile } from "./form-body";
import { mayManage, mayRemove, type MemberRole, type TeamRole } from "./team-roles";

/** As much as the server takes. */
export const LONGEST_NAME = 80;
export const LONGEST_DESCRIPTION = 280;

type Known = Pick<ChatProfile, "kind" | "ownerId" | "members" | "archived" | "external">;
type Listed = Pick<ChatMember, "userId" | "role">;

const isOwner = ({ kind, ownerId }: Known, userId: string) =>
    kind === ChatKind.group && ownerId === userId;

/**
 * What somebody is in it. In a chat of several people only its creator stands out, and everyone in
 * it does when that person's account is gone: one who leaves hands it on.
 */
function roleIn({ kind, ownerId, members }: Known, person: Listed): TeamRole {
    if (person.userId === ownerId) return "owner";
    if (kind !== ChatKind.people) return person.role;
    return members?.some((one) => one.userId === ownerId) ? "viewer" : "owner";
}

function myRole(chat: Known, userId: string): TeamRole | null {
    if (chat.kind !== ChatKind.group && chat.kind !== ChatKind.people) return null;
    const mine = chat.members?.find((one) => one.userId === userId);
    return mine ? roleIn(chat, mine) : null;
}

/** Its picture, name, description, and who can find it. */
export const canEditGroup = (chat: Known, userId: string): boolean =>
    chat.kind === ChatKind.group && !chat.archived && mayManage(myRole(chat, userId));

/** One with people of another team always stays private. */
export const canOpenGroup = (chat: Known, userId: string): boolean =>
    canEditGroup(chat, userId) && !chat.external;

/** The owner gives the group away instead, and nobody changes what they are themselves. */
export const canSetRole = (chat: Known, userId: string, target: Listed): boolean =>
    chat.kind === ChatKind.group &&
    mayManage(myRole(chat, userId)) &&
    target.userId !== userId &&
    target.userId !== chat.ownerId;

/** Oneself is leaving, not this. */
export function canTakeOut(chat: Known, userId: string, target: Listed): boolean {
    if (target.userId === userId || target.userId === chat.ownerId) return false;
    // Where everyone may, the other person is no owner whom nobody may touch.
    return mayRemove(myRole(chat, userId), chat.kind === ChatKind.people ? "viewer" : target.role);
}

export const canGiveAway = (chat: Known, userId: string): boolean =>
    isOwner(chat, userId) && !chat.archived;

/** Also putting it back, and deleting it. */
export const canArchive = isOwner;

export interface GroupChanges {
    title?: string;
    description?: string;
    isPrivate?: boolean;
    isHidden?: boolean;
}

/** "soft" can be brought back; "hard" cannot. */
export type DeleteMode = "soft" | "hard";

export type ChatAdmin = ReturnType<typeof createChatAdmin>;

export function createChatAdmin(options: {
    /** Null in a build with no servers: nothing is changed then. */
    api: (FileApi & Pick<PatchApi, "patch">) | null;
    /** Over the live connection: the others in the chat then see it at once. */
    send: (name: string, payload: unknown) => Promise<unknown>;
    /**
     * Something in it may be different now, also after a request that got no answer. It never
     * fails, and what is shown is new when it is over. `inList`: also what the chat list shows.
     */
    changed: (channelId: string, inList?: boolean) => Promise<void>;
}) {
    const { api, send, changed } = options;
    const at = (channelId: string, rest = "") =>
        `/api/v3/channels/${encodeURIComponent(channelId)}/${rest}`;

    async function after(
        channelId: string,
        work: () => Promise<unknown>,
        inList?: boolean
    ): Promise<void> {
        try {
            await work();
        } catch (error) {
            void changed(channelId, inList);
            throw error;
        }
        await changed(channelId, inList);
    }

    /** Fails as a request does. */
    async function live(name: string, payload: unknown): Promise<void> {
        const ack = (await send(name, payload)) as { ok?: unknown; api_refusal?: unknown } | null;
        if (!ack) throw new ApiError("offline");
        // Only for a 403 or 404 does the answer say whether the server itself wrote it.
        if (!ack.ok) throw new ApiError(ack.api_refusal === true ? "forbidden" : "rejected");
    }

    const update = (channelId: string, fields: Record<string, unknown>) =>
        after(channelId, () =>
            live("channel.update", {
                channel_id: channelId,
                channel_kind: ChatKind.group,
                ...fields,
            })
        );

    return {
        /** All of them or none. Only what is different is sent. */
        edit: (channelId: string, changes: GroupChanges) =>
            update(channelId, {
                title: changes.title,
                description: changes.description,
                is_private: changes.isPrivate,
                is_hidden: changes.isHidden,
            }),

        savePicture: (channelId: string, file: Omit<FormFile, "field">) =>
            after(
                channelId,
                async () =>
                    api?.putFile(at(channelId, "profile/image/"), {
                        ...file,
                        field: "profile_image",
                    }),
                true
            ),

        setRole: (channelId: string, userId: string, role: MemberRole) =>
            after(channelId, async () =>
                api?.patch(at(channelId, `members/${encodeURIComponent(userId)}/`), {
                    member_role: role,
                })
            ),

        /** `onOut`: right before the lists that show them change. */
        takeOut: (chat: { id: string; kind: number }, userId: string, onOut?: () => void) =>
            after(chat.id, async () => {
                await live("channel.member.remove", {
                    channel_id: chat.id,
                    channel_kind: chat.kind,
                    user_id: userId,
                });
                onOut?.();
            }),

        /** Who had it stays in it as everyone else. */
        giveTo: (channelId: string, userId: string) =>
            update(channelId, { owner_user_id: userId }),

        archive: (channelId: string, on: boolean) =>
            after(
                channelId,
                async () => api?.post(at(channelId, on ? "archive/" : "unarchive/"), {}),
                true
            ),

        remove: (channelId: string, mode: DeleteMode) =>
            after(channelId, async () => api?.delete(at(channelId), { mode }), true),
    };
}
