import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { ReportCard } from "@/features/safety/report-card";
import { ApiError, createApi } from "@shared/api";
import { blockedPreview } from "@shared/folding";
import type { Message } from "@shared/messages";
import { refusalLine, refusalOf } from "@shared/refusal";
import { answerDue, type ReportDetail } from "@shared/report-answers";
import { createSafety } from "@shared/safety";
import { safetyEn } from "@/i18n/safety-en";

jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

const running: { stop(): void }[] = [];
afterEach(() => running.splice(0).forEach((one) => one.stop()));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

const open = {
    id: "r1",
    item: { kind: "message", messageId: "m1" },
    reason: "harassment",
    team: { id: "t", name: "Juniper Kiosks" },
    goesTo: "team",
    escalatedAt: null,
    status: "open",
    outcome: null,
    createdAt: new Date().toISOString(),
    answeredBy: null,
    reporter: { name: "Mika Lund" },
    reportedPerson: { name: "Viktor Hale" },
    canDeleteItem: true,
    note: "It is the third time.",
    copy: { text: "Stop posting here.", chatId: "c1", sentAt: "2026-12-24T09:31:00Z" },
};

async function setup() {
    const server = {
        report: { ...open } as object,
        /** For answering, and apart from that for reading. */
        refuses: null as ApiError | null,
        unreadable: null as ApiError | null,
        sent: [] as { path: string; body: unknown }[],
    };
    const api = {
        async get(path: string) {
            if (path === "/api/v2/runtime-config/") return { report_and_block: true };
            if (path === "/api/v3/blocks/") return { blocks: [] };
            if (server.unreadable) throw server.unreadable;
            return { report: server.report };
        },
        async post(path: string, body: { outcome?: string }) {
            if (server.refuses) throw server.refuses;
            server.sent.push({ path, body });
            server.report = {
                ...open,
                status: "answered",
                outcome: body.outcome ?? "item_deleted",
                answeredBy: { name: "Sam" },
            };
            return { report: server.report };
        },
    };
    const safety = createSafety({
        store: { mark: async () => null, setMark: async () => {} },
        api: api as never,
        userId: "me",
        teamId: "t",
    });
    running.push(safety);
    await safety.refresh();
    const state = { status: "ready", data: { safety } };
    jest.mocked(useDataState).mockReturnValue(state as unknown as DataState);
    return server;
}

const button = (name: string) => screen.getByRole("button", { name });
const card = (props: { onAnswered?: () => void } = {}) =>
    render(<ReportCard reportId="r1" fallback="Somebody reported a message" {...props} />);

test("a report says who, why, where and what, and is answered in place", async () => {
    const server = await setup();
    const onAnswered = jest.fn();
    await card({ onAnswered });
    await settle();
    expect(screen.getByText("Mika Lund reported a message")).toBeOnTheScreen();
    expect(screen.getByText("Harassment or bullying")).toBeOnTheScreen();
    expect(screen.getByText(/^Juniper Kiosks · Answer by /)).toBeOnTheScreen();
    expect(screen.getByText("Stop posting here.")).toBeOnTheScreen();
    expect(screen.getByText("Mika Lund's note: “It is the third time.”")).toBeOnTheScreen();
    await fireEvent.press(button("No action"));
    await settle();
    expect(server.sent).toEqual([
        { path: "/api/v3/reports/r1/answer/", body: { outcome: "kept" } },
    ]);
    expect(screen.getByText("No action · Sam")).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
    expect(onAnswered).toHaveBeenCalled();
});

test("deleting asks first, also whether the writer is told", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const server = await setup();
    await card();
    await settle();
    await fireEvent.press(button("Delete message"));
    const [title, message, buttons] = alert.mock.calls[0]!;
    expect(title).toBe("Delete this message?");
    expect(message).toContain("Viktor Hale is told");
    expect(server.sent).toEqual([]);
    const quietly = (buttons as AlertButton[])[1]!;
    expect(quietly.text).toBe("Delete, don't tell Viktor Hale");
    await act(async () => quietly.onPress!());
    await settle();
    expect(server.sent).toEqual([
        { path: "/api/v3/reports/r1/delete-item/", body: { tellAuthor: false } },
    ]);
    expect(screen.getByText("Deleted · Sam")).toBeOnTheScreen();
    alert.mockRestore();
});

test("an answer that does not go through says so, and one given already is read again", async () => {
    const server = await setup();
    await card();
    await settle();
    server.refuses = new ApiError("server", 500);
    await fireEvent.press(button("Handled"));
    await settle();
    expect(screen.getByText("That did not work. Try again.")).toBeOnTheScreen();
    server.report = { ...open, status: "answered", outcome: "handled" };
    server.refuses = new ApiError("rejected", 409, false, false, false, "already_answered");
    await fireEvent.press(button("Handled"));
    await settle();
    expect(screen.getByText("Handled")).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
});

test("an answer somebody else gave first is told to the Inbox, once", async () => {
    const server = await setup();
    const onAnswered = jest.fn();
    await card({ onAnswered });
    await settle();
    server.report = { ...open, status: "answered", outcome: "kept" };
    server.refuses = new ApiError("rejected", 409, false, false, false, "already_answered");
    await fireEvent.press(button("Handled"));
    await settle();
    expect(screen.getByText("No action")).toBeOnTheScreen();
    expect(onAnswered).toHaveBeenCalledTimes(1);
});

test("a card on the screen reads again when the Inbox says it was answered", async () => {
    const server = await setup();
    const view = await card();
    await settle();
    expect(button("Handled")).toBeOnTheScreen();
    server.report = { ...open, status: "answered", outcome: "handled" };
    await view.rerender(
        <ReportCard reportId="r1" fallback="Somebody reported a message" closed />
    );
    await settle();
    expect(screen.getByText("Handled")).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
});

test("a report that cannot be read keeps its row's words", async () => {
    const server = await setup();
    server.unreadable = new ApiError("not-found", 404);
    await card();
    await settle();
    expect(screen.getByText("Somebody reported a message")).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
});

test("the team has a day to answer, and only its own open reports have one", () => {
    const report = { createdAt: 1_000, outcome: null, toSupport: false, escalated: false };
    const due = 1_000 + 86_400_000;
    expect(answerDue(report as ReportDetail, 2_000)).toBe(due);
    expect(answerDue(report as ReportDetail, due)).toBeNull();
    expect(answerDue({ ...report, toSupport: true } as ReportDetail, 2_000)).toBeNull();
    expect(answerDue({ ...report, outcome: "kept" } as ReportDetail, 2_000)).toBeNull();
});

test("a refusal of the filter says what was found, cut when long", async () => {
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({
            status: 422,
            json: async () => ({ error: "Not sent.", code: "filter_link", found: "x".repeat(70) }),
        }),
        token: async () => "a",
    });
    const error = await api.post("/api/v2/task/", {}).catch((caught: unknown) => caught);
    const refusal = refusalOf(error)!;
    expect(refusal.kind).toBe("link");
    // Kept beside the error, so a log of it holds none of the words.
    expect(JSON.stringify(error)).not.toContain("xxx");
    expect(refusalLine(safetyEn.filter, "sent", refusal)).toBe(
        `Not sent: a known scam link “${"x".repeat(60)}…”`
    );
});

test("the chat list names a blocked writer, not in a direct chat or for a task", () => {
    const latest = { sender: { userId: "vik", userName: "Viktor" } } as unknown as Message;
    const safety = { on: true, ids: new Set(["vik"]), list: "ready" as const };
    expect(blockedPreview(latest, safety, 2)).toEqual({ id: "vik", name: "Viktor" });
    expect(blockedPreview(latest, safety, 1)).toBeNull();
    expect(blockedPreview({ ...latest, taskId: 4 }, safety, 3)).toBeNull();
    expect(blockedPreview(null, safety, 2)).toBeNull();
});
