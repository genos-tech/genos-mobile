/** A file of its own: the app's session must still be unread when the app starts. */
import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";

import { SESSION_KEYS } from "@shared/session";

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

test("a link that starts the app is still followed after the session is read", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await keyStore.set(SESSION_KEYS.renewalToken, "test-renewal-0");
    await keyStore.set(
        SESSION_KEYS.account,
        '{"userId":"u","teamId":"t","name":"Sample","email":"s@example.com"}'
    );
    await renderRouter("./src/app", { initialUrl: "/task/57" });
    // What the task screen shows with nothing on the device and no answer.
    expect(await screen.findByText("Couldn’t load the tasks")).toBeOnTheScreen();
    expect(screen).toHavePathname("/task/57");
    // Opened once, by the router alone: one step back is the app's first screen.
    await act(async () => jest.runOnlyPendingTimers());
    await act(async () => router.back());
    expect(screen).toHavePathname("/");
});
