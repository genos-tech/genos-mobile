/** A file of its own: the app's session must still be unread when the app starts. */
import { renderRouter, screen } from "expo-router/testing-library";

import { SESSION_KEYS } from "@shared/session";

jest.mock("@/platform/database", () => ({
    openDatabase: async () => ({
        run: async () => {},
        all: async () => [],
        transaction: async () => {},
        close: async () => {},
    }),
    removeDatabase: async () => {},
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
    expect(await screen.findByText("Reference 57")).toBeOnTheScreen();
});
