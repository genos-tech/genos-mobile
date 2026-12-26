/** The to-dos with the real store and calls, and a small server that keeps genos-api's rules. */
import { createStore, migrate } from "@/features/offline/store";
import { dateOf } from "@/i18n/time";
import { ApiError, type PatchApi } from "@shared/api";
import type { Captured } from "@shared/capture";
import { createTodoServer } from "@shared/todo-server";
import { createTodos } from "@shared/todos";

import { nodeDatabase } from "./node-database";

type Row = Record<string, unknown> & { itemId: number; localDate: string };

export const TODAY = "2026-12-26";
export const NOW = new Date(2026, 11, 26, 10).getTime();

/** What happens to one request: `work` does what was asked. */
type Trouble = (work: () => unknown, call: { method: string; path: string }) => unknown;

export class FakeTodoServer {
    rows: Row[] = [];
    tags: Record<string, unknown>[] = [];
    reminders = new Map<number, number>();
    schedules: Record<string, unknown>[] = [];
    calls: { method: string; path: string; body?: unknown }[] = [];
    up = true;
    now = () => NOW;
    trouble: Trouble | null = null;
    /** Holds back the answers to reads. */
    slow: Promise<void> | null = null;
    private used = new Map<unknown, number>();
    private ids = 100;

    add(title: string, over: Record<string, unknown> = {}): Row {
        const row: Row = {
            itemId: (this.ids += 1),
            localDate: TODAY,
            title,
            notes: null,
            isCompleted: false,
            tsCompletedAt: null,
            parentItemId: null,
            categoryId: null,
            sortOrder: 0,
            via: null,
            ...over,
        };
        this.rows.push(row);
        return row;
    }
    find = (id: unknown) => this.rows.find((row) => row.itemId === Number(id));
    writes = () => this.calls.filter(({ method }) => method !== "GET");
    titles = () => this.rows.map((row) => row.title);

    private no = (status: number, code?: string) => {
        const kind = status === 404 ? "not-found" : status === 403 ? "forbidden" : "rejected";
        return new ApiError(kind, status, status < 405 && status > 402, false, false, code);
    };

    private do(method: string, path: string, body: Record<string, unknown>): unknown {
        if (path === "/api/v2/todo/groups/") {
            const from = dateOf(this.now() - 24 * 60 * 60 * 1000);
            const isOld = (row: Row) =>
                row.isCompleted === true &&
                dateOf(Date.parse(String(row.tsCompletedAt))) < from &&
                row.localDate < from &&
                row.localDate !== body.whole_days;
            const rows = this.rows.filter((row) => !isOld(row));
            const days = [...new Set(rows.map((row) => row.localDate))];
            const copy = (row: Row) => ({ ...row, localDate: undefined });
            return {
                groups: days.map((localDate) => ({
                    localDate,
                    items: rows.filter((row) => row.localDate === localDate).map(copy),
                })),
            };
        }
        if (path === "/api/v2/todo/categories/") {
            if (method === "GET") return this.tags;
            const { name, color } = body;
            const known = this.tags.find((one) => one.name === name);
            if (known) return known;
            const tag = { categoryId: (this.ids += 1), name, color };
            this.tags.push(tag);
            return tag;
        }
        const tagged = /categories\/(\d+)\/$/.exec(path);
        if (tagged) {
            const tag = this.tags.find((one) => one.categoryId === Number(tagged[1]));
            if (!tag) throw this.no(404);
            if (method !== "DELETE") return Object.assign(tag, body);
            this.tags = this.tags.filter((one) => one !== tag);
            for (const one of [...this.rows, ...this.schedules]) {
                if (one.categoryId === tag.categoryId) one.categoryId = null;
            }
            return undefined;
        }
        const fields = () => ({
            ...("title" in body && { title: body.title }),
            ...("rrule" in body && { rrule: body.rrule }),
            ...("start_date" in body && { startDate: body.start_date }),
            ...("category_id" in body && { categoryId: body.category_id }),
            ...("is_active" in body && { isActive: body.is_active }),
        });
        if (path === "/api/v2/todo/schedules/") {
            if (method === "GET") return this.schedules;
            const made = { scheduleId: (this.ids += 1), lastMaterializedDate: null, ...fields() };
            this.schedules.push(made);
            return made;
        }
        const scheduled = /schedules\/(\d+)\/$/.exec(path);
        if (scheduled) {
            const one = this.schedules.find((s) => s.scheduleId === Number(scheduled[1]));
            if (!one) throw this.no(404);
            if (method !== "DELETE") return Object.assign(one, fields());
            this.schedules = this.schedules.filter((s) => s !== one);
            return undefined;
        }
        const claimed = /schedules\/(\d+)\/claim\/$/.exec(path);
        if (claimed) {
            const one = this.schedules.find(({ scheduleId }) => scheduleId === Number(claimed[1]));
            if (!one) throw this.no(404);
            if (one.lastMaterializedDate === body.date) return { claimed: false, item: null };
            one.lastMaterializedDate = body.date;
            const { title, categoryId } = one;
            return {
                claimed: true,
                item: { ...this.add(String(title), { localDate: body.date, categoryId }) },
            };
        }
        if (path === "/api/v2/todo/reminders/") {
            return {
                reminders: [...this.reminders].map(([itemId, at]) => ({
                    itemId,
                    remindAt: new Date(at).toISOString(),
                })),
            };
        }
        if (path === "/api/v2/todo/items/") {
            const known = this.used.get(body.correlation_id);
            if (known !== undefined) {
                const row = this.find(known);
                if (!row) throw this.no(410, "correlation_item_unavailable");
                return { ...row };
            }
            if (!String(body.title).trim()) throw this.no(400);
            const parent = body.parent_item_id === null ? null : this.find(body.parent_item_id);
            if (parent === undefined || parent?.parentItemId) throw this.no(400);
            if (parent && parent.localDate !== body.local_date) throw this.no(400);
            const row = this.add(String(body.title), {
                localDate: body.local_date,
                notes: body.notes,
                parentItemId: body.parent_item_id,
                categoryId: parent ? parent.categoryId : body.category_id,
            });
            this.used.set(body.correlation_id, row.itemId);
            return { ...row };
        }
        const [, id, rest] = /items\/(\d+)\/(reminder\/)?$/.exec(path) ?? [];
        const row = this.find(id);
        if (!row) throw this.no(404);
        if (rest) {
            if (method === "DELETE") return void this.reminders.delete(row.itemId);
            const at = Date.parse(String(body.remindAt));
            if (row.isCompleted || at < this.now()) throw this.no(400);
            this.reminders.set(row.itemId, at);
            return {};
        }
        if (method === "GET") return { ...row };
        if (method === "DELETE") {
            this.rows = this.rows.filter((one) => one !== row && one.parentItemId !== row.itemId);
            this.reminders.delete(row.itemId);
            return undefined;
        }
        if (row.parentItemId && ("local_date" in body || "category_id" in body))
            throw this.no(400);
        if ("title" in body) row.title = body.title;
        if ("notes" in body) row.notes = body.notes;
        if ("category_id" in body) row.categoryId = body.category_id;
        if ("local_date" in body) {
            for (const one of this.rows) {
                if (one === row || one.parentItemId === row.itemId)
                    one.localDate = String(body.local_date);
            }
        }
        if ("is_completed" in body) {
            if (body.is_completed && !row.isCompleted)
                row.tsCompletedAt = new Date(this.now()).toISOString();
            if (!body.is_completed) row.tsCompletedAt = null;
            row.isCompleted = body.is_completed;
            if (row.isCompleted) this.reminders.delete(row.itemId);
        }
        return { ...row };
    }

    private async ask<T>(method: string, path: string, body?: unknown): Promise<T> {
        this.calls.push({ method, path, body });
        if (!this.up) throw new ApiError("offline");
        const work = () => this.do(method, path, (body ?? {}) as Record<string, unknown>);
        const answer: unknown =
            method !== "GET" && this.trouble ? this.trouble(work, { method, path }) : work();
        if (method === "GET") await this.slow;
        return answer as T;
    }

    api: PatchApi = {
        get: (path, query) => this.ask("GET", path, query),
        post: (path, body) => this.ask("POST", path, body),
        put: (path, body) => this.ask("PUT", path, body),
        patch: (path, body) => this.ask("PATCH", path, body),
        delete: (path) => this.ask("DELETE", path),
    };
}

/** Does the work, and its answer is lost on the way. */
export const lost: Trouble = (work) => {
    work();
    throw new ApiError("offline");
};

const running = new Set<{ stop: () => void }>();
export function stopTodos() {
    running.forEach((one) => one.stop());
    running.clear();
}

let made = 0;
/** `on`: the database of an app that was closed. */
export async function testTodos(
    server: FakeTodoServer | null,
    { on = nodeDatabase(), captured = [] as Captured[], slow = false } = {}
) {
    await migrate(on);
    const store = createStore(on);
    if (slow) {
        // As on a phone: the answer comes in another turn, not at once as in this process.
        const { setMark } = store;
        store.setMark = async (...mark) => {
            await new Promise((go) => setTimeout(go, 1));
            return setMark(...mark);
        };
    }
    const clock = { now: NOW };
    const errors: unknown[] = [];
    /** What quick capture is told that it need not send any more. */
    const told: string[] = [];
    if (server) server.now = () => clock.now;
    const todos = createTodos({
        store,
        server: server && createTodoServer(server.api, "t"),
        captured: () => captured,
        onMade: (id) => void told.push(id),
        today: () => dateOf(clock.now),
        newId: () => `own-${(made += 1)}`,
        now: () => clock.now,
        onError: (error) => void errors.push(error),
    });
    running.add(todos);
    await todos.open();
    return { todos, store, db: on, clock, errors, captured, told };
}
