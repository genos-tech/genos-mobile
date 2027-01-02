/** Where report and block shows up in screens that are there without it, and what it counts. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { ChatListRow } from "@/features/chats/chat-row";
import { RequestCard } from "@/features/inbox/request-card";
import { type DataState, useDataState } from "@/features/data/data";
import { createStore, migrate } from "@/features/offline/store";
import { filtered } from "@/features/safety/filtered";
import { ReportAnswer } from "@/features/safety/report-answer";
import { openReport } from "@/features/safety/actions";
import { useTimes } from "@/i18n/time";
import { FlaggedRow } from "@/features/flags/flagged-row";
import { type Chat, ChatKind, createChats } from "@shared/chats";
import type { Request } from "@shared/inbox";
import { type Item, ItemType } from "@shared/inbox-server";
import type { Message, Unsent } from "@shared/messages";
import { createRefusals } from "@shared/refusal";
import { watchBlocks } from "@shared/safety";

import { nodeDatabase } from "./helpers/node-database";
import { safetyOf } from "./helpers/safety";

jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
    router: { push: jest.fn() },
    useFocusEffect: () => {},
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/safety/actions", () => ({ openReport: jest.fn() }));

const running: { stop(): void }[] = [];
beforeEach(() => jest.clearAllMocks());
afterEach(() => running.splice(0).forEach((one) => one.stop()));

async function open(options: Parameters<typeof safetyOf>[0]) {
    const made = await safetyOf(options);
    running.push(made.safety);
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { safety: made.safety },
    } as unknown as DataState);
    return made;
}

const sent = "2026-12-24T09:00:00Z";
const message = (seq: number, userId: string, over: Partial<Message> = {}): Message => ({
    id: `m${seq}`,
    channelId: "c1",
    seq,
    isThreadReply: false,
    sender: { userId, userName: userId === "vik" ? "Viktor Hale" : "Ben Okafor" },
    body: [{ type: "paragraph", content: [{ type: "text", text: "Stop posting here." }] }],
    bodyText: "Stop posting here.",
    tsSent: sent,
    tsUpdated: sent,
    deletedAt: null,
    ...over,
});
const group: Chat = {
    id: "c1",
    kind: ChatKind.group,
    title: "Design review",
    unreadCount: 0,
    latestMessage: message(1, "vik"),
    tsCreated: sent,
};

function Row() {
    const times = useTimes();
    const nothing = () => {};
    return (
        <ChatListRow
            chat={group}
            draft={undefined}
            userId="me"
            times={times}
            now={Date.parse(sent)}
            onOpen={nothing}
            onPeek={nothing}
            onAct={nothing}
        />
    );
}

test.each([
    [false, /Stop posting here\./],
    [true, /Message from Viktor Hale/],
])("the chat list with report and block %s shows %s", async (on, words) => {
    await open({ on, blocked: [["vik", "Viktor Hale"]] });
    await render(<Row />);
    expect(screen.getByLabelText(words)).toBeOnTheScreen();
});

test("an answer of Genos can be reported only while report and block is on", async () => {
    await open({ on: false });
    const off = await render(<ReportAnswer runId="r1" answer="Yes." />);
    expect(off.toJSON()).toBeNull();
    await off.unmount();

    await open({ on: true });
    const answer = "Yes.\n\n- [Print tickets](task:203): **blocked**";
    await render(<ReportAnswer runId="r1" answer={answer} />);
    await fireEvent.press(screen.getByRole("button", { name: "Report answer" }));
    expect(openReport).toHaveBeenCalledWith(
        expect.objectContaining({ item: { kind: "assistant_answer", runId: "r1" } })
    );
    // Quoted as it reads, without the signs it is written with.
    expect(jest.mocked(openReport).mock.lastCall![0].quote!.text).toBe(
        "Yes.\n• Print tickets: blocked"
    );
});

test.each([false, true])(
    "with report and block %s, a report in the Inbox has its own card",
    async (on) => {
        const { asked } = await open({ on });
        const entry: Item = {
            kind: "item",
            key: "i1",
            at: Date.parse(sent),
            id: 1,
            type: ItemType.contentReport,
            read: false,
            status: "pending",
            sender: null,
            body: { title: "A report about a message" },
            optionals: { kind: "content_report", report_id: "r1" },
        };
        const names = { name: () => null, ofProject: () => null };
        const nothing = () => {};
        await render(
            <RequestCard
                request={{ entry, waiting: true } as unknown as Request}
                userId="me"
                names={names}
                times={{ moment: () => "" } as unknown as ReturnType<typeof useTimes>}
                now={Date.parse(sent)}
                draft=""
                offline={false}
                actions={{
                    open: nothing,
                    answer: nothing,
                    decide: nothing,
                    type: nothing,
                    takeBack: nothing,
                }}
            />
        );
        await act(async () => {});
        expect(asked.includes("/api/v3/reports/r1/")).toBe(on);
    }
);

test("a new message of a blocked person is not counted as unread, nor as a mention", async () => {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    await store.putChats([{ ...group, latestMessage: message(1, "ben") }], []);
    await store.save(message(1, "ben"));
    let blocked: ReadonlySet<string> = new Set(["vik"]);
    const chats = createChats({
        store,
        api: null,
        userId: "me",
        teamId: "t",
        blocked: () => blocked,
    });
    await chats.open();
    running.push(chats);
    const names = [{ type: "mention", props: { userId: "me", userName: "Mika" } }];
    const arrive = async (next: Message) => {
        await act(() => store.save(next));
        await act(async () => void chats.onEvent("message.created", next));
        await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
        return chats.get().chats[0]!;
    };
    expect(
        await arrive(message(2, "vik", { body: [{ type: "paragraph", content: names }] }))
    ).toMatchObject({ unreadCount: 0, mentionedAt: null });
    expect(await arrive(message(3, "ben"))).toMatchObject({ unreadCount: 1 });
    // The device's copy counts the same way.
    expect(await store.unreadAfter("c1", "m1", "me", 3, ["vik"])).toMatchObject({ unread: 1 });
    blocked = new Set();
    expect(await store.unreadAfter("c1", "m1", "me", 3)).toMatchObject({ unread: 2 });
});

describe("a message that the content filter did not take", () => {
    const unsent = (over: Partial<Unsent> = {}): Unsent => ({
        correlationId: "u1",
        channelId: "c1",
        parentId: null,
        body: [{ type: "paragraph", content: [{ type: "text", text: "you stupid thing" }] }],
        bodyText: "you stupid thing",
        createdAt: 0,
        failed: true,
        ...over,
    });
    const handle = (draft = "") => {
        const refusals = createRefusals();
        const saveDraft = jest.fn(async () => {});
        const remove = jest.fn(async () => {});
        const giveBackDraft = jest.fn();
        const onRefused = filtered({
            giveBackDraft,
            refusals,
            draftOf: () => draft,
            saveDraft,
            remove,
            onError: (error) => {
                throw error;
            },
        });
        return { refusals, saveDraft, remove, giveBackDraft, onRefused };
    };

    test("goes back into the empty field, with the reason", async () => {
        const { refusals, saveDraft, remove, onRefused } = handle();
        onRefused(unsent(), { kind: "word", found: "stupid" });
        await act(async () => {});
        expect(refusals.get("c1")).toEqual({ kind: "word", found: "stupid" });
        expect(saveDraft).toHaveBeenCalledWith("c1", "you stupid thing");
        expect(remove).toHaveBeenCalledWith("u1");
    });

    test("the draft of an AI app it came from goes back with it, before the message goes", async () => {
        const { remove, giveBackDraft, onRefused } = handle();
        onRefused(unsent({ draftId: "d1" }), { kind: "link" });
        await act(async () => {});
        expect(giveBackDraft).toHaveBeenCalledWith("c1", "d1");
        const [gave] = giveBackDraft.mock.invocationCallOrder;
        expect(gave).toBeLessThan(remove.mock.invocationCallOrder[0]!);
    });

    test("stays where it failed when something newer is in the field", async () => {
        const { refusals, saveDraft, remove, onRefused } = handle("newer words");
        onRefused(unsent({ parentId: "m9" }), { kind: "link" });
        await act(async () => {});
        expect(refusals.get("m9")).toEqual({ kind: "link" });
        expect(saveDraft).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
    });

    test("stays where it failed when it was also meant for the chat", async () => {
        const { saveDraft, remove, onRefused } = handle();
        onRefused(unsent({ parentId: "m9", alsoInChannel: true }), { kind: "link" });
        await act(async () => {});
        expect(saveDraft).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
    });
});

function Flagged() {
    const times = useTimes();
    const nothing = () => {};
    return (
        <FlaggedRow
            id="m1"
            message={message(1, "vik")}
            chat="Design review"
            done={false}
            remindAt={null}
            times={times}
            now={Date.parse(sent)}
            onOpen={nothing}
            onMark={nothing}
            onRemind={nothing}
        />
    );
}

test.each([
    [false, /Stop posting here\./],
    [true, /Message from Viktor Hale/],
])("a to-do made of a message, with report and block %s, shows %s", async (on, words) => {
    await open({ on, blocked: [["vik", "Viktor Hale"]] });
    await render(<Flagged />);
    expect(screen.getByLabelText(words)).toBeOnTheScreen();
});

test("a block and an unblock ask for the lists again, the Inbox among them", async () => {
    const { safety } = await open({ blocked: [["vik", "Viktor Hale"]] });
    const changed = jest.fn();
    const stop = watchBlocks(safety, changed);
    await safety.unblock("vik");
    expect(changed).toHaveBeenCalledTimes(1);
    await safety.block({ id: "vik", name: "Viktor Hale", picture: null, deleted: false });
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
});

test("a blocked person's own chat says so, and shows nothing as new", async () => {
    await open({ blocked: [["ben", "Ben Okafor"]] });
    const chat = {
        id: "c1",
        kind: 1,
        dmPartner: { userId: "ben", userName: "Ben Okafor" },
        unreadCount: 2,
        markedUnread: false,
        latestMessage: message(1, "ben"),
        tsCreated: sent,
    };
    const Row = () => (
        <ChatListRow
            chat={chat}
            draft={undefined}
            userId="me"
            times={useTimes()}
            now={Date.parse(sent)}
            onOpen={jest.fn()}
            onPeek={jest.fn()}
            onAct={jest.fn()}
        />
    );
    await render(<Row />);
    expect(screen.getByText("Blocked")).toBeOnTheScreen();
    expect(screen.queryByText("2")).toBeNull();
    expect(screen.queryByRole("button", { name: /unread/ })).toBeNull();
});
