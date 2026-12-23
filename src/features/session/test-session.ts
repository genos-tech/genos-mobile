import type { Grant, RenewAnswer, SessionServer, Tokens } from "@shared/session";

/**
 * A session that talks to no server, for tests and for test builds. It can reach no data.
 * The real sign-in replaces it when the server offers app sessions.
 */
export const TEST_SESSION_ENABLED = __DEV__ || process.env.EXPO_PUBLIC_TEST_SESSION === "1";

let issued = 0;
const tokens = (): Tokens => {
    issued += 1;
    return {
        accessToken: `test-access-${issued}`,
        expiresIn: 300,
        renewalToken: `test-renewal-${issued}`,
    };
};

export const testGrant = (): Grant => ({
    ...tokens(),
    account: { userId: "test-user", teamId: "test-team", name: "Test account" },
});

export const testServer: SessionServer = {
    renew: async (token): Promise<RenewAnswer> =>
        token.startsWith("test-renewal-")
            ? { kind: "renewed", tokens: tokens() }
            : { kind: "ended" },
    end: async () => {},
};

/** Used by builds without the test session: there is no server to renew against yet. */
export const noServer: SessionServer = {
    renew: async () => ({ kind: "unavailable" }),
    end: async () => {},
};
