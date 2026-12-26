/** Passkeys, with a scripted server and a scripted iPhone behind the app's own code. */
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { flow } from "@/features/session/flow";
import { session } from "@/features/session/session";

const mockSheet = jest.fn<Promise<Record<string, string>>, [string, string, string[]]>();
const mockClose = jest.fn(async () => {});
jest.mock("expo", () => {
    const expo = jest.requireActual("expo");
    const passkeys = {
        site: () => "genosai.dev",
        ask: (site: string, challenge: string, allowed: string[]) =>
            mockSheet(site, challenge, allowed),
        close: () => mockClose(),
    };
    return {
        ...expo,
        requireOptionalNativeModule: (name: string) =>
            name === "GenosPasskey" ? passkeys : expo.requireOptionalNativeModule(name),
    };
});
type Body = Record<string, unknown>;
type Answer = { status: number; body: unknown } | null;
const mockServer = jest.fn<Answer | Promise<Answer>, [string, Body]>();

jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: null },
}));
jest.mock("@/platform/http", () => ({
    send: async (url: string, init: { body?: string }) => {
        if (url.endsWith("/app/versions/")) return { status: 200, json: async () => ({}) };
        const path = url.replace("https://api.example.test/api/v2/", "");
        const answer = await mockServer(path, JSON.parse(init.body ?? "{}"));
        if (!answer) throw new Error("offline");
        return { status: answer.status, json: async () => answer.body };
    },
}));
jest.mock("@/features/data/data", () => {
    const starting = { status: "starting" };
    return {
        startData: async () => null,
        pauseData: async () => {},
        useDataState: () => starting,
    };
});
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const { keyStore } = jest.requireMock("@/platform/key-store");

const signedIn: Answer = {
    status: 200,
    body: {
        access: "a1",
        expires_in: 1800,
        renewal_token: "r1",
        account: { user_id: "u1", name: "Sample", email: "s@example.com", team_id: "t1" },
    },
};
const refusal = (status: number, code?: string): Answer => ({ status, body: { code } });
const options = (id: string, allowed: string[] = [], rpId = "genosai.dev"): Answer => ({
    status: 200,
    body: {
        challenge_id: id,
        publicKey: {
            // The bytes fb ff fe: base64url and base64 write them differently.
            challenge: "-__-",
            rpId,
            allowCredentials: allowed.map((one) => ({ id: one, type: "public-key" })),
            userVerification: "required",
        },
    },
});
const signed = {
    outcome: "signed",
    id: "+/8=",
    clientData: "e30=",
    authenticatorData: "AAE=",
    signature: "/+8=",
    userHandle: "dTE=",
};
const credential = {
    id: "-_8",
    rawId: "-_8",
    type: "public-key",
    response: {
        clientDataJSON: "e30",
        authenticatorData: "AAE",
        signature: "_-8",
        userHandle: "dTE",
    },
    clientExtensionResults: {},
};

const FIRST = "app/session/passkey/";
const SECOND = "app/session/mfa/passkey/";
const serves = (answers: Record<string, Answer | Promise<Answer>>) =>
    mockServer.mockImplementation((path) =>
        path in answers
            ? answers[path]!
            : path === "app/session/end/"
              ? { status: 200, body: { ended: true } }
              : refusal(404)
    );
const requests = (path: string) =>
    mockServer.mock.calls.filter(([url]) => url === path).map(([, body]) => body);
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const opened = () => waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));

const PASSKEY = "Sign in with a passkey";
const INSTEAD = "Use a passkey instead";

async function open() {
    await renderRouter("./src/app", { initialUrl: "/" });
    await screen.findByText("Sign in to Genos");
}

beforeEach(async () => {
    serves({});
    await session.signOut();
    keyStore.values.clear();
    flow.reset();
    mockServer.mockClear();
    mockSheet.mockReset().mockResolvedValue(signed);
    mockClose.mockClear();
});

describe("instead of a password", () => {
    test("one press and the phone's own check open the app", async () => {
        serves({ [`${FIRST}options/`]: options("c1"), [`${FIRST}verify/`]: signedIn });
        await open();
        await screen.findByRole("button", { name: PASSKEY });
        await press(PASSKEY);
        await opened();
        // No passkey is named: whoever asks learns nothing about an account.
        expect(mockSheet).toHaveBeenCalledWith("genosai.dev", "+//+", []);
        expect(requests(`${FIRST}verify/`)).toEqual([{ challenge_id: "c1", credential }]);
        expect(session.state).toMatchObject({ status: "signed-in", account: { userId: "u1" } });
    });

    test.each([
        ["does not offer it", refusal(404)],
        ["is of another website", options("c1", [], "example.com")],
        ["cannot be reached", null],
    ])("no button when the server %s", async (_, answer) => {
        serves({ [`${FIRST}options/`]: answer });
        await open();
        await waitFor(() => expect(requests(`${FIRST}options/`)).toHaveLength(1));
        await act(async () => {});
        expect(screen.queryByRole("button", { name: PASSKEY })).toBeNull();
        expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    });

    test("closing the sheet says nothing and leaves every way as it was", async () => {
        serves({ [`${FIRST}options/`]: options("c1") });
        mockSheet.mockResolvedValue({ outcome: "closed" });
        await open();
        await fireEvent.changeText(screen.getByLabelText("Email"), "s@example.com");
        await screen.findByRole("button", { name: PASSKEY });
        await press(PASSKEY);
        await waitFor(() => expect(screen.getByRole("button", { name: PASSKEY })).toBeEnabled());
        expect(requests(`${FIRST}verify/`)).toEqual([]);
        expect(screen.queryByText(/passkey didn’t work/)).toBeNull();
        expect(screen.getByLabelText("Email").props.value).toBe("s@example.com");
        expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });

    test.each<[string, Record<string, string>, Answer]>([
        ["the server refuses it", signed, refusal(401, "passkey_not_accepted")],
        ["iOS could not finish", { outcome: "failed", reason: "1004" }, signedIn],
    ])("when %s, it says so and signs nobody in", async (_, sheet, answer) => {
        serves({ [`${FIRST}options/`]: options("c1"), [`${FIRST}verify/`]: answer });
        mockSheet.mockResolvedValue(sheet);
        await open();
        await screen.findByRole("button", { name: PASSKEY });
        await press(PASSKEY);
        expect(
            await screen.findByText("That passkey didn’t work. Try again, or sign in another way.")
        ).toBeOnTheScreen();
        expect(session.state.status).toBe("signed-out");
    });

    test("each press asks for a new challenge", async () => {
        let asked = 0;
        mockServer.mockImplementation((path) =>
            path === `${FIRST}options/`
                ? options(`c${++asked}`)
                : refusal(401, "passkey_not_accepted")
        );
        await open();
        await screen.findByRole("button", { name: PASSKEY });
        await press(PASSKEY);
        await screen.findByText(/passkey didn’t work/);
        await press(PASSKEY);
        await waitFor(() => expect(requests(`${FIRST}verify/`)).toHaveLength(2));
        expect(requests(`${FIRST}verify/`).map((one) => one.challenge_id)).toEqual(["c2", "c3"]);
    });
});

describe("instead of the code", () => {
    const codeNeeded = (methods: string[]): Answer => ({
        status: 200,
        body: { mfa_required: true, mfa_token: "m1", methods },
    });
    async function reach(methods: string[], answers: Record<string, Answer | Promise<Answer>>) {
        serves({ "app/session/password/": codeNeeded(methods), ...answers });
        await open();
        await fireEvent.changeText(screen.getByLabelText("Email"), "s@example.com");
        await fireEvent.changeText(screen.getByLabelText("Password"), "pw");
        await press("Sign in");
        await screen.findByLabelText("Authentication code");
    }
    const both = ["totp", "passkey"];

    test("the passkeys of that account do", async () => {
        await reach(both, { [`${SECOND}options/`]: options("c2", ["-_8"]), [SECOND]: signedIn });
        await press(INSTEAD);
        await opened();
        expect(requests(`${SECOND}options/`)).toEqual([{ mfa_token: "m1" }]);
        expect(mockSheet).toHaveBeenCalledWith("genosai.dev", "+//+", ["+/8="]);
        expect(requests(SECOND)).toEqual([{ mfa_token: "m1", challenge_id: "c2", credential }]);
    });

    test("an account without a passkey is asked for the code alone", async () => {
        await reach(["totp"], {});
        expect(screen.queryByRole("button", { name: INSTEAD })).toBeNull();
    });

    test("a refused one says so, and the code still works", async () => {
        await reach(both, {
            [`${SECOND}options/`]: options("c2", ["-_8"]),
            [SECOND]: refusal(401, "passkey_not_accepted"),
            "app/session/mfa/": signedIn,
        });
        await press(INSTEAD);
        await screen.findByText("That passkey didn’t work. Try again, or enter your code.");
        await fireEvent.changeText(screen.getByLabelText("Authentication code"), "123456");
        await opened();
    });

    test("when the password step is too old, it starts over and says why", async () => {
        await reach(both, { [`${SECOND}options/`]: refusal(401, "mfa_token_invalid") });
        await press(INSTEAD);
        await waitFor(() => expect(screen).toHavePathname("/sign-in"));
        expect(screen.getByText(/Enter your password again/)).toBeOnTheScreen();
        expect(mockSheet).not.toHaveBeenCalled();
    });

    test("going back before the sheet opens keeps it shut", async () => {
        let answer!: (value: Answer) => void;
        await reach(both, { [`${SECOND}options/`]: new Promise((resolve) => (answer = resolve)) });
        await press(INSTEAD);
        await act(async () => router.back());
        await act(async () => answer(options("c2", ["-_8"])));
        expect(mockSheet).not.toHaveBeenCalled();
        expect(mockClose).toHaveBeenCalled();
    });

    test("going back while the server looks at it signs nobody in", async () => {
        let answer!: (value: Answer) => void;
        await reach(both, {
            [`${SECOND}options/`]: options("c2", ["-_8"]),
            [SECOND]: new Promise((resolve) => (answer = resolve)),
        });
        await press(INSTEAD);
        await waitFor(() => expect(requests(SECOND)).toHaveLength(1));
        await act(async () => router.back());
        await act(async () => answer(signedIn));
        expect(session.state.status).toBe("signed-out");
        await waitFor(() =>
            expect(requests("app/session/end/")).toEqual([{ renewal_token: "r1" }])
        );
    });
});
