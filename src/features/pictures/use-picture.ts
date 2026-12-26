/**
 * The picture of a person, a project or a group, once it is on this device. Until then, and where
 * there is none, the letter or the symbol stands there.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { useFile, useFiles } from "@/features/files/use-files";
import { keepFace } from "@/platform/push-faces";
import { type Chat, ChatKind } from "@shared/chats";

const never = () => () => {};

export interface PictureOf {
    userId?: string | null;
    projectId?: number | null;
    /** Where the answer that is shown says the picture is. */
    path?: unknown;
}

export function usePicture({ userId, projectId, path }: PictureOf) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const pictures = data?.profilePictures;
    // What the team's list says is newer than what stands in an old message.
    const listed = useSyncExternalStore(pictures?.subscribe ?? never, () =>
        userId ? (pictures?.of(userId) ?? null) : null
    );
    // A project's picture comes with its chat.
    const chats = projectId ? data?.chats : undefined;
    const ofProject = useSyncExternalStore(chats?.subscribe ?? never, () => {
        const chat = chats
            ?.get()
            .chats.find((one) => one.kind === ChatKind.project && one.projectId === projectId);
        return typeof chat?.profileImageUrl === "string" ? chat.profileImageUrl : "";
    });
    const address = listed ?? (typeof path === "string" && path ? path : ofProject);
    const files = useFiles();
    const file = useFile(address, "picture", !!address);
    /** The system emptied the cache under it: it is fetched again. */
    const onLost = useCallback(() => void files?.lost(address), [files, address]);
    const uri = file.status === "ready" ? file.file.uri : null;
    useEffect(() => {
        if (userId && uri) keepFace(userId, uri);
    }, [userId, uri]);
    return { uri, onLost };
}

/** Where the picture of a chat is: the other person's in a direct one, else the chat's own. */
export function chatPicture(chat: Chat | null | undefined): PictureOf {
    if (!chat) return {};
    if (chat.kind !== ChatKind.direct) return { path: chat.profileImageUrl };
    const partner = chat.dmPartner as { userId?: string; avatarImgPath?: string } | null;
    return { userId: partner?.userId, path: partner?.avatarImgPath };
}
