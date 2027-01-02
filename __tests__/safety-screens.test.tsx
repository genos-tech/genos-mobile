import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, Linking, Text } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { openBlock, openReport, type ReportSubject } from "@/features/safety/actions";
import { BlockScreen } from "@/features/safety/block-screen";
import { BlockedScreen } from "@/features/safety/blocked-screen";
import { FoldLine } from "@/features/safety/fold-line";
import { PersonSafety, UnblockButton, YouBlocked } from "@/features/safety/person-safety";
import { ReportScreen } from "@/features/safety/report-screen";
import { SafetyToast } from "@/features/safety/safety-toast";
import { hideToast } from "@/features/safety/toast";
import { useFolds } from "@/features/safety/use-folds";
import { type Api, ApiError } from "@shared/api";
import type { Message } from "@shared/messages";
import { createSafety } from "@shared/safety";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => {
    const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
    /** The system's button, as a screen reader finds it. */
    const Button = ({
        accessibilityLabel,
        disabled,
        onPress,
    }: {
        accessibilityLabel?: string;
        disabled?: boolean;
        onPress: () => void;
    }) => (
        <Text
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ disabled: !!disabled }}
            onPress={disabled ? undefined : onPress}
        />
    );
    const Toolbar = Object.assign(({ children }: { children: unknown }) => children, { Button });
    return {
        Color: {},
        Stack: { Screen: () => null, Toolbar },
        useRouter: () => mockRouter,
        get router() {
            return mockRouter;
        },
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

const running: { stop(): void }[] = [];
beforeEach(() => jest.clearAllMocks());
afterEach(async () => {
    await act(async () => hideToast());
    running.splice(0).forEach((one) => one.stop());
});
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

const viktor = { id: "vik", name: "Viktor Hale", picture: null, deleted: false };

async function setup({ on = true, blocked = [] as string[], wrong = false } = {}) {
    const server = {
        sent: [] as { path: string; body?: unknown }[],
        refuses: null as ApiError | null,
        blockRefuses: null as ApiError | null,
        /** Holds a request back until it is let go. */
        held: Promise.resolve(),
        goesTo: "team",
    };
    const api = {
        async get(path: string) {
            if (path === "/api/v2/runtime-config/") {
                return on
                    ? {
                          report_and_block: true,
                          report_reasons_to_support: ["hate", "sexual"],
                          report_answer_wrong: wrong,
                      }
                    : {};
            }
            return {
                blocks: blocked.map((id) => ({
                    person: { id, name: id === "vik" ? viktor.name : id },
                    blockedAt: "2026-12-24T12:00:00Z",
                })),
            };
        },
        async post(path: string, body: unknown) {
            await server.held;
            if (server.refuses) throw server.refuses;
            if (path === "/api/v3/blocks/" && server.blockRefuses) throw server.blockRefuses;
            server.sent.push({ path, body });
            return { report: { goesTo: server.goesTo } };
        },
        async delete(path: string) {
            if (server.refuses) throw server.refuses;
            server.sent.push({ path });
        },
    } as unknown as Api;
    const safety = createSafety({
        store: { mark: async () => null, setMark: async () => {} },
        api,
        userId: "me",
        teamId: "t",
    });
    running.push(safety);
    await safety.refresh();
    const state = { status: "ready", data: { safety } };
    jest.mocked(useDataState).mockReturnValue(state as unknown as DataState);
    return { server, safety };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const radio = (name: string) => screen.getByRole("radio", { name });

const message: ReportSubject = {
    item: { kind: "message", messageId: "m1" },
    title: "message",
    quote: { name: viktor.name, time: "9:31", text: "Stop posting here." },
    person: viktor,
};

async function reporting(subject: ReportSubject = message) {
    openReport(subject);
    await render(
        <>
            <ReportScreen />
            <SafetyToast />
        </>
    );
}

test("nothing is sent before a reason is chosen", async () => {
    const { server } = await setup();
    await reporting();
    expect(mockRouter.push).toHaveBeenCalledWith("/report");
    expect(screen.getByText("Stop posting here.")).toBeOnTheScreen();
    await fireEvent.press(button("Send report"));
    await settle();
    expect(server.sent).toEqual([]);
});

test("the community rules open from the report, and are no choice", async () => {
    await setup();
    await reporting();
    const site = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await fireEvent.press(screen.getByRole("link", { name: "Community Rules" }));
    expect(site.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/community-rules"]);
    expect(screen.queryByRole("radio", { name: "Community Rules" })).toBeNull();
});

test("a report that also blocks says both, and the block can be taken back", async () => {
    const { server, safety } = await setup();
    await reporting();
    await fireEvent.press(radio("Spam or scam"));
    await fireEvent(
        screen.getByRole("switch", { name: "Also block Viktor Hale" }),
        "valueChange",
        true
    );
    await fireEvent.press(button("Send report"));
    await settle();
    expect(server.sent.map(({ path }) => path)).toEqual(["/api/v3/reports/", "/api/v3/blocks/"]);
    expect(mockRouter.back).toHaveBeenCalled();
    expect(screen.getByText("Reported and blocked")).toBeOnTheScreen();
    await fireEvent.press(button("Undo block"));
    await settle();
    expect([...safety.get().ids]).toEqual([]);
    expect(screen.getByText("Viktor Hale is unblocked.")).toBeOnTheScreen();
});

test("someone already blocked is not offered to block again", async () => {
    await setup({ blocked: ["vik"] });
    await reporting();
    expect(screen.queryByRole("switch", { name: /Also block/ })).toBeNull();
    expect(screen.getByText(/Viktor Hale isn’t told\./)).toBeOnTheScreen();
});

test("at the limit of blocks the report is said to be sent, with nothing to try again", async () => {
    const { server } = await setup();
    await reporting();
    await fireEvent.press(radio("Spam or scam"));
    await fireEvent(
        screen.getByRole("switch", { name: "Also block Viktor Hale" }),
        "valueChange",
        true
    );
    server.blockRefuses = new ApiError("rejected", 409, false, false, false, "block_limit");
    await fireEvent.press(button("Send report"));
    await settle();
    expect(
        screen.getByText(/^Report sent to your team’s managers\. You have blocked/)
    ).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("some reasons go to Genos support, whatever was picked", async () => {
    const { server } = await setup();
    server.goesTo = "support";
    await reporting();
    await fireEvent.press(radio("Hate or threats"));
    expect(radio("Team managers")).toBeDisabled();
    expect(radio("Genos support")).toBeSelected();
    expect(screen.getByText(/Genos support answers these\./)).toBeOnTheScreen();
    // The person's own pick comes back with another reason.
    await fireEvent.press(radio("Something else"));
    expect(radio("Team managers")).toBeSelected();
    await fireEvent.press(button("Send report"));
    await settle();
    expect(server.sent[0]!.body).toMatchObject({ reason: "other", toSupport: false });
    expect(screen.getByText("Report sent to Genos support.")).toBeOnTheScreen();
});

test("a report that does not go through stays, and says why", async () => {
    const { server } = await setup();
    server.refuses = new ApiError("server", 429, false, false, false, "report_limit");
    await reporting();
    await fireEvent.press(radio("Spam or scam"));
    await fireEvent.press(button("Send report"));
    await settle();
    expect(screen.getByText(/today’s limit for reports/)).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test("a failure that comes after the sheet was closed is still told", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { server } = await setup();
    let release = () => {};
    server.held = new Promise<void>((resolve) => (release = resolve));
    server.refuses = new ApiError("offline");
    openReport(message);
    const view = await render(<ReportScreen />);
    await fireEvent.press(radio("Spam or scam"));
    await fireEvent.press(button("Send report"));
    await view.unmount();
    release();
    await settle();
    expect(alert).toHaveBeenCalledWith(
        "Report message",
        "You’re offline. Try again when you’re connected."
    );
    alert.mockRestore();
});

test("an answer of Genos goes to support, with the question only when chosen", async () => {
    const { server } = await setup();
    server.goesTo = "support";
    await reporting({
        item: { kind: "assistant_answer", runId: "r1" },
        title: "answer",
        quote: { name: "Genos", time: "", text: "An answer." },
    });
    // Nothing to choose: it is only said who sees it.
    expect(screen.queryByRole("radio", { name: "Team managers" })).toBeNull();
    expect(screen.getByText(/Your team doesn’t see it\./)).toBeOnTheScreen();
    // A server that does not take it: not offered.
    expect(screen.queryByRole("radio", { name: "Wrong or made up" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /Also block/ })).toBeNull();
    await fireEvent(
        screen.getByRole("switch", { name: "Include the question" }),
        "valueChange",
        true
    );
    await fireEvent.press(radio("Something else"));
    await fireEvent.press(button("Send report"));
    await settle();
    expect(server.sent[0]!.body).toMatchObject({
        item: { kind: "assistant_answer", runId: "r1", includeQuestion: true },
    });
});

test("an answer of Genos can be reported as wrong, where the server takes it", async () => {
    const { server } = await setup({ wrong: true });
    server.goesTo = "support";
    await reporting({
        item: { kind: "assistant_answer", runId: "r1" },
        title: "answer",
        quote: { name: "Genos", time: "", text: "An answer." },
    });
    await fireEvent.press(radio("Wrong or made up"));
    await fireEvent.press(button("Send report"));
    await settle();
    expect(server.sent[0]!.body).toMatchObject({ reason: "wrong" });
});

test("a person's report is never offered the reason for answers", async () => {
    await setup({ wrong: true });
    await reporting();
    expect(screen.queryByRole("radio", { name: "Wrong or made up" })).toBeNull();
});

test("the block question says what happens, then blocks", async () => {
    const { server } = await setup();
    openBlock(viktor);
    await render(<BlockScreen />);
    expect(screen.getByText("Block Viktor Hale?")).toBeOnTheScreen();
    expect(
        screen.getByText("Viktor Hale isn’t told. You still share projects.")
    ).toBeOnTheScreen();
    server.refuses = new ApiError("server", 500);
    await fireEvent.press(button("Block"));
    await settle();
    expect(screen.getByText("The block did not work. Try again.")).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    server.refuses = null;
    await fireEvent.press(button("Block"));
    await settle();
    expect(server.sent).toEqual([{ path: "/api/v3/blocks/", body: { userId: "vik" } }]);
    expect(mockRouter.back).toHaveBeenCalled();
});

test("blocked people can be unblocked, down to none", async () => {
    const { server } = await setup({ blocked: ["vik"] });
    await render(<BlockedScreen />);
    expect(screen.getByText("Since Dec 24, 2026")).toBeOnTheScreen();
    server.refuses = new ApiError("server", 500);
    await fireEvent.press(button("Unblock"));
    await settle();
    expect(screen.getByText("Viktor Hale is still blocked. Try again.")).toBeOnTheScreen();
    server.refuses = null;
    await fireEvent.press(button("Unblock"));
    await settle();
    expect(screen.getByText("You haven’t blocked anyone.")).toBeOnTheScreen();
});

/** What report and block add to a person's page. */
function About() {
    return (
        <>
            <YouBlocked userId="vik" name="Viktor Hale" />
            <UnblockButton userId="vik" name="Viktor Hale" />
            <PersonSafety userId="vik" name="Viktor Hale" detail="Technician" picture="" />
        </>
    );
}

test("a person's page offers a report and a block", async () => {
    await setup();
    await render(<About />);
    await fireEvent.press(button("Report person"));
    expect(mockRouter.push).toHaveBeenCalledWith("/report");
    await fireEvent.press(button("Block"));
    expect(mockRouter.push).toHaveBeenCalledWith("/block");
});

test("the page of a blocked person says so and unblocks in place", async () => {
    const { server } = await setup({ blocked: ["vik"] });
    await render(<About />);
    expect(screen.getByText("You blocked Viktor Hale.")).toBeOnTheScreen();
    // Unblocking is the button above the rows; blocking again is not offered beside it.
    expect(screen.queryByRole("button", { name: "Block" })).toBeNull();
    expect(button("Report person")).toBeOnTheScreen();
    server.refuses = new ApiError("server", 500);
    await fireEvent.press(button("Unblock"));
    await settle();
    expect(screen.getByText(/Viktor Hale is still blocked|Couldn’t unblock/)).toBeOnTheScreen();
    server.refuses = null;
    await fireEvent.press(button("Unblock"));
    await settle();
    expect(screen.queryByText("You blocked Viktor Hale.")).toBeNull();
    expect(button("Block")).toBeOnTheScreen();
});

test("a person's page has no report or block while the server does not offer it", async () => {
    await setup({ on: false });
    const page = await render(<About />);
    expect(page.toJSON()).toBeNull();
});

const said = (id: string, userId: string): Message => ({
    id,
    channelId: "c1",
    seq: Number(id),
    isThreadReply: false,
    sender: { userId, userName: userId === "vik" ? viktor.name : "Ana" },
    tsSent: "2026-12-24T12:00:00Z",
    tsUpdated: "2026-12-24T12:00:00Z",
    deletedAt: null,
    mentions: [],
});

const talk = [said("1", "ana"), said("2", "vik"), said("3", "vik")].map((one) => ({
    message: one,
    newDay: false,
}));

function Talk() {
    const fold = useFolds(talk, 2);
    return talk.map(({ message: one }) => {
        const folded = fold(one.id);
        return (
            <Text key={one.id}>
                {folded?.line ? (
                    <FoldLine
                        text={folded.line.text}
                        open={folded.line.open}
                        onToggle={folded.line.toggle}
                    />
                ) : null}
                {folded?.hidden ? null : <Text>{`Words ${one.id}`}</Text>}
            </Text>
        );
    });
}

test("folded messages open with Show, and close again when another person is blocked", async () => {
    const { safety } = await setup({ blocked: ["vik"] });
    await render(<Talk />);
    expect(screen.getByText("Words 1")).toBeOnTheScreen();
    expect(screen.queryByText("Words 2")).toBeNull();
    await fireEvent.press(button("2 messages from Viktor Hale. Show"));
    expect(screen.getByText("Words 2")).toBeOnTheScreen();
    expect(screen.getByText("Words 3")).toBeOnTheScreen();
    await act(async () => void (await safety.block({ ...viktor, id: "otto", name: "Otto" })));
    expect(screen.queryByText("Words 2")).toBeNull();
});
