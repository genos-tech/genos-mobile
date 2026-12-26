/** A link of the website that arrives while there is no screen for it: kept for after sign-in. */
import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";

import { redirectSystemPath } from "@/app/+native-intent";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";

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

const app = "./src/app";
const TASK = "https://genosai.dev/workspace/tasks/project/1/task/57";

const signIn = async () => {
    await act(async () => {
        await session.start(testGrant());
    });
    await act(async () => jest.runOnlyPendingTimers());
};

beforeEach(async () => {
    await session.signOut();
});

test("signed out, a link leads to sign-in, and opens after it", async () => {
    await renderRouter(app, { initialUrl: TASK });
    expect(screen).toHavePathname("/sign-in");
    await signIn();
    expect(screen).toHavePathname("/task/57");
    // Back from it is the app, not the sign-in.
    await act(async () => router.back());
    expect(screen).toHavePathname("/");
});

test("a link while the sign-in screen is up leaves that screen alone, and waits", async () => {
    await renderRouter(app, { initialUrl: "/" });
    expect(screen).toHavePathname("/sign-in");
    expect(redirectSystemPath({ path: TASK, initial: false })).toBeNull();
    expect(screen).toHavePathname("/sign-in");
    await signIn();
    expect(screen).toHavePathname("/task/57");
});

test("it is opened once, not at every sign-in", async () => {
    await renderRouter(app, { initialUrl: TASK });
    await signIn();
    await act(async () => {
        await session.signOut();
    });
    await signIn();
    expect(screen).not.toHavePathname("/task/57");
});

test("while the app is open, a link goes to the router as before", async () => {
    await signIn();
    expect(redirectSystemPath({ path: TASK, initial: false })).toBe("/task/57");
});
