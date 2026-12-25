/** Flags and reminders with the real store, and a server that keeps what it is told. */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { createFlags, type Flag } from "@shared/flags";
import type { Message } from "@shared/messages";

import { nodeDatabase } from "./node-database";

export const NOW = Date.parse("2026-12-24T09:00:00Z");

export const chatMessage = (id: string, over: Partial<Message> = {}): Message => ({
    id,
    channelId: "c1",
    channelKind: 2,
    seq: 7,
    isThreadReply: false,
    sender: { userId: "ben", userName: "Ben Okafor" },
    body: [{ type: "paragraph", content: [{ type: "text", text: `Words of ${id}` }] }],
    bodyText: `Words of ${id}`,
    tsSent: "2026-12-24T08:00:00Z",
    tsUpdated: "2026-12-24T08:00:00Z",
    deletedAt: null,
    ...over,
});

export async function testFlags({ now = () => NOW }: { now?: () => number } = {}) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const link = {
        up: true,
        /** For the live connection: another answer, or null for none. */
        ack: undefined as unknown,
        /** For a reminder. */
        refuse: null as ApiError | null,
        /** Runs before each answer to a question. */
        before: null as (() => unknown) | null,
        /** Messages the server has trouble with. */
        broken: new Set<string>(),
        /** A new reminder is answered after this. */
        wait: null as Promise<void> | null,
    };
    const server = {
        flags: new Map<string, Flag>(),
        reminders: new Map<string, string>(),
        messages: new Map<string, Message>(),
        asked: [] as string[],
        sent: [] as [string, unknown][],
    };
    let ids = 0;
    const flag = (messageId: string): Flag => {
        const made = server.flags.get(messageId) ?? {
            id: `f${(ids += 1)}`,
            messageId,
            tsCreated: new Date(NOW + ids * 1_000).toISOString(),
            completedAt: null,
        };
        server.flags.set(messageId, made);
        return made;
    };
    const api = {
        async get(path: string) {
            server.asked.push(path);
            if (!link.up) throw new ApiError("offline");
            const open = [...server.flags.values()].filter((one) => !one.completedAt);
            const reminders = [...server.reminders].map(([messageId, remindAt]) => ({
                messageId,
                remindAt,
            }));
            await link.before?.();
            if (path === "/api/v3/flags/") return { flags: open };
            if (path === "/api/v3/reminders/") return { reminders };
            if (link.broken.has(path.split("/")[4]!)) throw new ApiError("server", 500);
            const message = server.messages.get(path.split("/")[4]!);
            if (!message) throw new ApiError("not-found", 404, true);
            return message;
        },
        async post(path: string, body: { remindAt: string }) {
            server.asked.push(`POST ${path}`);
            await link.wait;
            if (link.refuse) throw link.refuse;
            const messageId = path.split("/")[4]!;
            server.reminders.set(messageId, body.remindAt);
            return { reminder: { messageId, ...body }, flag: flag(messageId) };
        },
        async delete(path: string) {
            server.asked.push(`DELETE ${path}`);
            if (link.refuse) throw link.refuse;
            server.reminders.delete(path.split("/")[4]!);
        },
    } as unknown as Api;
    const send = async (name: string, payload: unknown) => {
        server.sent.push([name, payload]);
        if (link.ack !== undefined) return link.ack;
        const { message_id: id } = payload as { message_id: string };
        if (name === "flag.remove") return { ok: server.flags.delete(id) };
        const done = name === "flag.complete" ? new Date(NOW).toISOString() : null;
        const data = { ...flag(id), completedAt: done };
        server.flags.set(id, data);
        return { ok: true, data };
    };
    /** The chats of this team. */
    const list = { status: "ready", chats: [{ id: "c1" }, { id: "c2" }] };
    let heard = () => {};
    const chats = {
        get: () => list,
        subscribe: (listener: () => void) => {
            heard = listener;
            return () => {};
        },
        set(ids: string[]) {
            list.chats = ids.map((id) => ({ id }));
            heard();
        },
    };
    const make = () => createFlags({ store, api, send, connected: () => link.up, chats, now });
    return { store, link, server, chats, flag, make, flags: make() };
}
