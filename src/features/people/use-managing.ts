/**
 * What an owner or an editor does from the page of a group or a project, row by row. What takes
 * something away, or gives it away, asks first.
 */
import { router } from "expo-router";
import { createElement, useRef, useState } from "react";
import { Alert } from "react-native";

import { Avatar } from "@/components/avatar";
import { Named } from "@/features/pick/option";
import { openPick } from "@/features/pick/pick";
import { type Messages, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { useIconScale } from "@/theme";
import { ApiError } from "@shared/api";
import { format } from "@shared/format";
import type { MemberRole } from "@shared/team-roles";

type GroupWords = Messages["chatPage"]["manage"];
/** What is said differently of a group and of a project. */
export type ManagingWords = Pick<GroupWords, "forbidden" | "roles"> & {
    transfer: Pick<GroupWords["transfer"], "hint" | "body">;
    archive: Pick<GroupWords["archive"], "open" | "title">;
    unarchive: Pick<GroupWords["unarchive"], "open">;
};

/** The changes themselves. Each fails as a request does. */
export interface Changes {
    setRole: (userId: string, role: MemberRole) => Promise<void>;
    giveTo: (userId: string) => Promise<void>;
    archive: (on: boolean) => Promise<void>;
}

export interface Member {
    userId: string;
    name: string;
    picture: string;
}

/** The page's own rows by name, a person's by their id. */
type Row = "transfer" | "archive" | "leave" | (string & {});

export type Managing = ReturnType<typeof useManaging>;

/** `changes`: null while the data is not there. */
export function useManaging(changes: Changes | null, own: ManagingWords) {
    const t = useMessages();
    const words = t.chatPage.manage;
    const scale = useIconScale();
    /** Each row by itself: a slow answer for one keeps nobody from the next. */
    const [busy, setBusy] = useState<ReadonlySet<Row>>(new Set());
    const running = useRef(new Set<Row>());
    /** Shown before the server has it, by person. */
    const [wanted, setWanted] = useState<Readonly<Record<string, MemberRole>>>({});

    /** Why it was not done, in words. `failed`: when nothing more is known. */
    const reason = (error: unknown, failed: string): string => {
        log.warn("manage.not_changed", { name: (error as Error).name });
        const kind = error instanceof ApiError ? error.kind : null;
        return kind === "offline" ? words.offline : kind === "forbidden" ? own.forbidden : failed;
    };
    /** Whether it was done. `quiet`: a question follows, so it is not the end yet. */
    const run = async (
        row: Row,
        title: string,
        failed: string,
        work: () => Promise<void>,
        quiet = false
    ): Promise<boolean> => {
        if (running.current.has(row)) return false;
        running.current.add(row);
        setBusy(new Set(running.current));
        try {
            await work();
            if (!quiet) haptics.success();
            return true;
        } catch (error) {
            haptics.error();
            Alert.alert(title, reason(error, failed));
            return false;
        } finally {
            running.current.delete(row);
            setBusy(new Set(running.current));
            setWanted(({ [row]: _, ...rest }) => rest);
        }
    };
    const ask = (title: string, body: string, yes: string, go: () => void, takes = false) =>
        Alert.alert(title, body, [
            { text: t.chat.cancel, style: "cancel" },
            { text: yes, style: takes ? "destructive" : "default", onPress: go },
        ]);

    const setRole = (member: Member & { role: string | null }, role: MemberRole) => {
        if (!changes || role === member.role || running.current.has(member.userId)) return;
        setWanted((before) => ({ ...before, [member.userId]: role }));
        void run(member.userId, member.name, words.roleFailed, async () => {
            await changes.setRole(member.userId, role);
            announce(`${member.name}, ${t.project.roles[role]}`);
        });
    };

    const giveAway = (members: Member[]) => {
        if (!changes) return;
        openPick(router, {
            title: words.transfer.open,
            search: words.transfer.search,
            people: true,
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
                    own.transfer.body,
                    words.transfer.transfer,
                    () =>
                        void run("transfer", words.transfer.open, words.transfer.failed, () =>
                            changes.giveTo(userId)
                        )
                );
            },
        });
    };

    const archive = (on: boolean) => {
        if (!changes) return;
        const title = on ? own.archive.open : own.unarchive.open;
        const failed = on ? words.archive.failed : words.unarchive.failed;
        const go = () => void run("archive", title, failed, () => changes.archive(on));
        // Putting it back takes nothing away.
        if (!on) return go();
        ask(own.archive.title, words.archive.body, words.archive.archive, go);
    };

    return { busy, wanted, run, ask, setRole, giveAway, archive };
}
