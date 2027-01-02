/** The inbox with the real store and calls, and a small server that keeps the same rules. */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { createInbox } from "@shared/inbox";
import { createInboxServer } from "@shared/inbox-server";

import { nodeDatabase } from "./node-database";

type Row = Record<string, unknown>;
export const NOW = Date.parse("2026-12-24T09:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

export const question = (comment: number, over: Row = {}): Row => ({
    task_id: 198,
    display_id: "KSK-198",
    task_title: "Order printer paper",
    project_id: 4,
    comment_id: comment,
    question: "Which paper width?",
    options: ["80 mm", "58 mm"],
    recommendation: "80 mm",
    recommended_option: "80 mm",
    due_date: "2026-12-25",
    asked_by: { id: "me", name: "Mika" },
    asked_at: at(5),
    ...over,
});
export const item = (itemId: number, itemType: number, over: Row = {}): Row => ({
    itemId,
    itemType,
    itemBody: [{ type: "paragraph", content: [{ type: "text", text: `Notice ${itemId}` }] }],
    isRead: false,
    requestStatus: "",
    isDeleted: false,
    tsSent: at(30 + itemId),
    sender: { userId: "clara", userName: "Clara Jensen" },
    itemOptionals: {},
    ...over,
});
export const activity = (id: string, over: Row = {}): Row => ({
    id,
    activityType: 3,
    teamId: "t",
    channelId: "c1",
    channelKind: 2,
    surfaceType: null,
    actor: { userId: "ben", userName: "Ben Okafor" },
    message: {
        id: `m-${id}`,
        channelId: "c1",
        isThreadReply: false,
        body: [{ type: "paragraph", content: [{ type: "text", text: `Words of ${id}` }] }],
        bodyText: `Words of ${id}`,
        deletedAt: null,
    },
    meta: {},
    isRead: false,
    tsCreated: at(10),
    ...over,
});

export class FakeServer {
    up = true;
    /** One refusal for one path. */
    refuse = new Map<string, ApiError>();
    /** The request arrives and its answer is lost. */
    lose = new Set<string>();
    questions: Row[] = [];
    answered: Row[] = [];
    items: Row[] = [];
    activities: Row[] = [];
    tombstones: string[] = [];
    notices: Row[] = [];
    /** What the routes of their own were told. */
    decided: Row[] = [];
    calls: string[] = [];
    asked: Record<string, (string | undefined)[]> = {};
    clock = 0;
    /** genos-api writes the requester's notice itself and says so in its reply. */
    tellsItself = false;
    gate: Promise<void> | null = null;

    private async call<T>(name: string, body: Row, work: () => T): Promise<T> {
        this.calls.push(name);
        if (!this.up) throw new ApiError("offline");
        const no = this.refuse.get(name);
        if (no) throw no;
        const answer = work();
        await this.gate;
        if (this.lose.delete(name)) throw new ApiError("offline");
        return answer;
    }

    private settle(id: unknown, status: string, repeatable = true) {
        const row = this.items.find((one) => one.itemId === id);
        if (!row) throw new ApiError("not-found", 404, true);
        const repeated = repeatable && row.requestStatus === status;
        const answered = row.requestStatus && row.requestStatus !== "pending";
        if (!repeated && answered) throw new ApiError("rejected", 409);
        Object.assign(row, { requestStatus: status, isRead: true, changed: this.clock });
        return {
            ...(repeated && { answeredNow: false }),
            ...(this.tellsItself && { noticeSent: true }),
        };
    }

    api: Api = {
        get: async <T>(path: string, query: Record<string, string | undefined> = {}) =>
            this.call(`GET ${path}`, query, () => {
                (this.asked[path] ??= []).push(query.since);
                this.clock += 1;
                const server_time = String(this.clock);
                if (path === "/api/v2/task/questions/open/") {
                    return { questions: [...this.questions], answered: [...this.answered] };
                }
                if (path === "/api/v2/inbox/") {
                    const items = this.items.filter(
                        (row) =>
                            (query.since || !row.isDeleted) &&
                            Number(row.changed ?? 0) >= Number(query.since ?? 0)
                    );
                    // Two pages, whenever there is enough for them.
                    const from = Number(query.cursor ?? 0);
                    const more = items.length > from + 2;
                    return {
                        server_time,
                        data: { items: items.slice(from, from + 2).map((row) => ({ ...row })) },
                        has_more: more,
                        next_cursor: more ? String(from + 2) : null,
                    };
                }
                return {
                    server_time,
                    activities: query.since
                        ? this.activities.filter(
                              (row) => Number(row.changed ?? 0) >= Number(query.since)
                          )
                        : this.activities,
                    tombstones: this.tombstones,
                    ids: this.activities.map((row) => row.id),
                    unread_ids: this.activities.filter((row) => !row.isRead).map((row) => row.id),
                    has_more: false,
                };
            }) as Promise<T>,
        put: async <T>(path: string, body: unknown) =>
            this.call(`PUT ${path}`, body as Row, () => {
                const sent = body as Row;
                if (path.endsWith("/read-batch/")) {
                    for (const row of this.activities) {
                        if ((sent.activity_ids as string[]).includes(String(row.id))) {
                            row.isRead = true;
                        }
                    }
                    return {};
                }
                const single = /^\/api\/v3\/activities\/(.+)\/read\/$/.exec(path);
                if (single) {
                    const row = this.activities.find((one) => one.id === single[1]);
                    if (row) Object.assign(row, { isRead: sent.is_read, changed: this.clock });
                    return { updated: row ? 1 : 0 };
                }
                if (sent.request_status) {
                    return { senderId: "clara", ...this.settle(sent.item_id, "rejected") };
                }
                const row = this.items.find((one) => one.itemId === sent.item_id);
                if (!row) throw new ApiError("not-found", 404, true);
                Object.assign(row, { isRead: sent.is_read, changed: this.clock });
                return {};
            }) as Promise<T>,
        post: async <T>(path: string, body: unknown) =>
            this.call(`POST ${path}`, body as Row, () => {
                const sent = body as Row;
                if (path === "/api/v2/inbox/") {
                    const same = JSON.stringify(sent);
                    if (!this.notices.some((one) => JSON.stringify(one) === same)) {
                        this.notices.push(sent);
                    }
                    return {};
                }
                if (path === "/api/v2/task/questions/answer/") {
                    if (this.answered.some((row) => row.comment_id === sent.comment_id)) {
                        throw new ApiError("rejected", 409);
                    }
                    const row = this.questions.find((one) => one.comment_id === sent.comment_id);
                    if (!row) throw new ApiError("not-found", 404, true);
                    this.answerElsewhere(row, String(sent.choice ?? sent.answer_text), "Mika");
                    return {};
                }
                if (path === "/api/v2/inbox/mark-read/") {
                    for (const row of this.items) {
                        const activity = [0, 6, 9, 10].includes(Number(row.itemType));
                        if (activity && Number(row.itemId) <= Number(sent.up_to_item_id)) {
                            Object.assign(row, { isRead: true, changed: this.clock });
                        }
                    }
                    return {};
                }
                if (path.endsWith("/respond/")) {
                    // Each names its request in its own way, and refuses a repeat.
                    const row = this.items.find((one) => {
                        const of = (one.itemOptionals ?? {}) as Row;
                        return sent.item_id !== undefined
                            ? one.itemId === sent.item_id
                            : sent.connection_id !== undefined
                              ? of.connection_id === sent.connection_id
                              : of.grant_id === sent.grant_id;
                    });
                    const yes = sent.decision === "approve" || sent.accept === true;
                    this.decided.push(sent);
                    this.settle(row?.itemId, yes ? "approved" : "rejected", false);
                    return {};
                }
                return {
                    attendee: "clara",
                    noteTitle: "Demo script",
                    projectName: "Kiosk launch",
                    project: 4,
                    // Teams and projects say "before" to a repeat, groups and notes refuse it.
                    ...this.settle(sent.item_id, "approved", /team|project/.test(path)),
                };
            }) as Promise<T>,
        delete: async () => {},
    };

    answerElsewhere(row: Row, choice: string, by: string) {
        this.questions = this.questions.filter((one) => one !== row);
        this.answered.push({ ...row, answer: { choice, text: null, by, where: "Genos" } });
    }
}

const opened: { stop: () => void }[] = [];
/** After every test: no timer stays behind. */
export const stopInboxes = () => opened.splice(0).forEach((inbox) => inbox.stop());

export async function testInbox(server = new FakeServer(), db = nodeDatabase()) {
    await migrate(db);
    const store = createStore(db);
    const errors: unknown[] = [];
    /** The app starts, with what the device has. */
    const open = async () => {
        const inbox = createInbox({
            store,
            server: createInboxServer(server.api, "t"),
            userId: "me",
            teamId: "t",
            now: () => NOW,
            onError: (error) => errors.push(error),
        });
        opened.push(inbox);
        await inbox.open();
        return inbox;
    };
    return { server, store, db, errors, open, inbox: await open() };
}

/** Until everything that was started is through. */
export const settled = async (test: () => boolean | undefined) => {
    // By the clock: a busy machine needs more turns for the same work.
    const end = performance.now() + 5_000;
    while (!test() && performance.now() < end) await new Promise((done) => setImmediate(done));
    if (!test()) throw new Error("it did not happen");
};
