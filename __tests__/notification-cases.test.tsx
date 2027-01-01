/**
 * Every notification of the phone does what the list says (MIP-4125).
 *
 * `notification_traffic.json` is what the server sent to the phone for each case, opened as the
 * notification extension opens it. Here it comes to the running app. The list belongs to
 * genos-api; `npm run notification-cases` copies it here.
 */
import { act } from "@testing-library/react-native";
import { renderRouter, screen } from "expo-router/testing-library";

import { linkOf } from "@/features/push/push";
import { toRoute } from "@/features/links/to-route";
import { SESSION_KEYS } from "@shared/session";

import list from "./notification-cases/notification_cases.json";
import recorded from "./notification-cases/notification_traffic.json";

jest.mock("@/platform/database", () => ({
    openDatabase: async () => ({
        run: async () => {},
        all: async () => [],
        transaction: async () => {},
        close: async () => {},
    }),
    databases: () => [],
    removeDatabase: async () => {},
    removeDatabases: async () => {},
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const mockPhone = {
    permission: jest.fn(async () => "undetermined"),
    ask: jest.fn(async () => "granted"),
    address: jest.fn(async () => ({ token: "ab", environment: "sandbox", bundleId: "x" })),
    key: jest.fn(async () => "the-key"),
    forget: jest.fn(async () => {}),
    setBadge: jest.fn(async () => {}),
};
jest.mock("@/platform/push", () => ({
    pushBuilt: true,
    phone: mockPhone,
    tapWaits: () => false,
}));

jest.mock("@/features/session/session", () => {
    const real = jest.requireActual("@/features/session/session");
    const answer = jest.fn(async () => ({}));
    return { ...real, api: { get: answer, post: answer, put: answer, delete: answer } };
});

let mockHandler: any = null;
let mockTapped: any = null;
jest.mock("expo-notifications", () => ({
    DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
    setNotificationHandler: (handler: unknown) => (mockHandler = handler),
    useLastNotificationResponse: () => mockTapped,
    clearLastNotificationResponse: () => (mockTapped = null),
}));

type Sent = { url: string; category: string; team?: string };
type Answer = string | { shows: string };
const sent = recorded as unknown as Record<string, { phone: Sent[] }>;

/** What the list says for the phone, today. */
const onThePhone = (one: (typeof list.cases)[number]): string => {
    const { today, differs, shows } = one as {
        today?: Record<string, string>;
        differs?: Record<string, Answer>;
        shows: keyof typeof list.patterns;
    };
    const answer: Answer = today?.phone ?? differs?.phone ?? list.patterns[shows].phone;
    return typeof answer === "string" ? answer : answer.shows;
};
const told = list.cases.filter((one) => onThePhone(one) !== "nothing");
const dataOf = (id: string) => {
    const { url, category, team } = sent[id]!.phone[0]!;
    return { url, category, team };
};
const inApp = (data: unknown) =>
    mockHandler.handleNotification({ request: { identifier: "n1", content: { data } } });
/** The app's path of what it leads to. */
const pathOf = (data: Sent) => toRoute(linkOf(data)!).split("?")[0]!;

async function start(path: string) {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await keyStore.set(SESSION_KEYS.renewalToken, "test-renewal-0");
    await keyStore.set(
        SESSION_KEYS.account,
        '{"userId":"u","teamId":"t","name":"Sample","email":"s@example.com"}'
    );
    await renderRouter("./src/app", { initialUrl: path });
    await act(async () => void jest.advanceTimersByTime(100));
    await act(async () => void jest.advanceTimersByTime(100));
}

test("the server sends one to the phone in exactly the cases of the list", () => {
    const { phone } = { phone: list.cases.filter(({ id }) => sent[id]!.phone.length === 1) };
    expect(phone.map(({ id }) => id)).toEqual(told.map(({ id }) => id));
    expect(told.length).toBeGreaterThan(50);
});

test("with the app open on another screen each one shows, and a call has the app's own card", async () => {
    await start("/settings");
    const shown: Record<string, unknown> = {};
    for (const { id } of told) shown[id] = await inApp(dataOf(id));
    const right = (id: string) => {
        const isCall = dataOf(id).category === "huddle_ring";
        return {
            shouldShowBanner: !isCall,
            shouldShowList: !isCall,
            shouldPlaySound: true,
            shouldSetBadge: false,
        };
    };
    expect(shown).toEqual(Object.fromEntries(told.map(({ id }) => [id, right(id)])));
});

/** Their address has no screen in the app yet (MIP-4155). */
const ONLY_OPENS_THE_APP = [
    "ai_app_milestone_deleted.own_app",
    "ai_app_note_deleted.own_app",
    "ai_app_refusal_burst.own_app",
    "ai_app_app_connected.own_app",
    "api_key_leaked.genos",
    "ai_answer_done.genos",
    "ai_answer_failed.genos",
];
test("a tap leads to a screen of the app", () => {
    const lost = told.filter(({ id }) => linkOf(dataOf(id)) === null);
    expect(lost.map(({ id }) => id)).toEqual(ONLY_OPENS_THE_APP);
});

// One case for each kind of address: the rest differ in their ids only.
const kinds = new Map(
    told
        .filter(({ id }) => !ONLY_OPENS_THE_APP.includes(id))
        .map(({ id }) => [dataOf(id).url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/g, "…"), id])
);
test.each([...kinds])("a tap on %s opens it", async (_kind, id) => {
    const { url, category } = dataOf(id);
    mockTapped = {
        actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
        notification: { request: { identifier: "n1", content: { data: { url, category } } } },
    };
    await start("/settings");
    expect(screen).toHavePathname(pathOf({ url, category }));
});
