/** What an owner or an editor does from the page of a chat, one at a time. What takes something
 * away, or gives it away, asks first. */
import { useRouter } from "expo-router";
import { createElement, useRef, useState } from "react";
import { Alert } from "react-native";

import { Avatar } from "@/components/avatar";
import { rowLeaves } from "@/components/moving-list";
import { useDataState } from "@/features/data/data";
import { openPick } from "@/features/pick/pick";
import { Named } from "@/features/pick/option";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { useIconScale } from "@/theme";
import { ApiError } from "@shared/api";
import type { ChatMember, ChatProfile } from "@shared/chat-profile";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { MemberRole } from "@shared/team-roles";

/** Why it was not done, in words. `failed`: when nothing more is known. */
export function useReason() {
    const words = useMessages().chatPage.manage;
    return (error: unknown, failed: string): string => {
        log.warn("chat.not_changed", { name: (error as Error).name });
        const kind = error instanceof ApiError ? error.kind : null;
        return kind === "offline"
            ? words.offline
            : kind === "forbidden"
              ? words.forbidden
              : failed;
    };
}

/** The page's own rows by name, a person's by their id. */
type Row = "transfer" | "archive" | (string & {});

export function useManaging(id: string, name: string) {
    const t = useMessages();
    const words = t.chatPage.manage;
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.chatAdmin : null;
    const router = useRouter();
    const reason = useReason();
    const scale = useIconScale();
    const [busy, setBusy] = useState<Row | null>(null);
    /** Shown before the server has it. */
    const [wanted, setWanted] = useState<MemberRole | null>(null);
    const running = useRef(false);

    const run = async (row: Row, title: string, failed: string, work: () => Promise<void>) => {
        if (running.current) return;
        running.current = true;
        setBusy(row);
        try {
            await work();
            haptics.success();
        } catch (error) {
            haptics.error();
            Alert.alert(title, reason(error, failed));
        } finally {
            running.current = false;
            setBusy(null);
            setWanted(null);
        }
    };
    const ask = (title: string, body: string, yes: string, go: () => void, takes = false) =>
        Alert.alert(title, body, [
            { text: t.chat.cancel, style: "cancel" },
            { text: yes, style: takes ? "destructive" : "default", onPress: go },
        ]);

    const setRole = (member: ChatMember, role: MemberRole) => {
        if (!admin || role === member.role || running.current) return;
        setWanted(role);
        void run(member.userId, member.name, words.roleFailed, async () => {
            await admin.setRole(id, member.userId, role);
            announce(`${member.name}, ${t.project.roles[role]}`);
        });
    };

    const takeOut = (chat: Pick<ChatProfile, "kind">, member: ChatMember) => {
        if (!admin) return;
        const who = {
            name: member.name,
            // One without a name of its own is called after its people.
            scope: chat.kind === ChatKind.people ? words.conversation : name,
        };
        const go = () =>
            void run(member.userId, member.name, words.takeOut.failed, async () => {
                await admin.takeOut({ id, kind: chat.kind }, member.userId, rowLeaves);
            });
        ask(
            format(words.takeOut.title, who),
            format(words.takeOut.body, who),
            words.takeOut.open,
            go,
            true
        );
    };

    const giveAway = (members: ChatMember[]) => {
        if (!admin) return;
        openPick(router, {
            title: words.transfer.open,
            search: words.transfer.search,
            options: members.map((one) => ({
                key: one.userId,
                name: one.name,
                shown: createElement(Named, {
                    name: one.name,
                    mark: createElement(Avatar, {
                        name: one.name,
                        size: 28 * scale,
                        userId: one.userId,
                        path: one.picture,
                    }),
                }),
            })),
            onPick: (userId) => {
                const next = members.find((one) => one.userId === userId)?.name ?? "";
                ask(
                    format(words.transfer.title, { name: next }),
                    words.transfer.body,
                    words.transfer.transfer,
                    () =>
                        void run("transfer", words.transfer.open, words.transfer.failed, () =>
                            admin.giveTo(id, userId)
                        )
                );
            },
        });
    };

    const archive = (on: boolean) => {
        if (!admin) return;
        const said = on ? words.archive : words.unarchive;
        const go = () => void run("archive", said.open, said.failed, () => admin.archive(id, on));
        // Putting it back takes nothing away.
        if (!on) return go();
        const { title, body, archive: yes } = words.archive;
        ask(title, body, yes, go);
    };

    return { busy, wanted, setRole, takeOut, giveAway, archive };
}
