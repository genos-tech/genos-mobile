import { refused } from "@shared/app-session";
import type { Grant, RenewAnswer, SessionServer, Tokens } from "@shared/session";

import type { SignInFlow } from "./flow";

/**
 * A session that talks to no server, for tests and for development builds. It can reach no data.
 * A release build has neither switch (`app.config.ts` refuses the second one).
 */
export const TEST_SESSION_ENABLED = __DEV__ || process.env.EXPO_PUBLIC_TEST_SESSION === "1";

const RENEWAL = "test-renewal-";

let issued = 0;
const tokens = (): Tokens => {
    issued += 1;
    return {
        accessToken: `test-access-${issued}`,
        expiresIn: 300,
        renewalToken: `${RENEWAL}${issued}`,
    };
};

export const testGrant = (): Grant => ({
    ...tokens(),
    account: {
        userId: "test-user",
        teamId: "test-team",
        name: "Test account",
        email: "test@example.com",
    },
});

/** The step of signing in that the simulator job wants a picture of. */
export function testFlow(path: unknown): Partial<SignInFlow> {
    if (path === "/two-step") return { pending: "test" };
    if (path === "/sign-in-error") return { refused: refused("credentials") };
    if (path === "/welcome") return { showAccount: true };
    return {};
}

/** Answers for test sessions itself and leaves every other one to the real server. */
export const withTestSessions = (real: SessionServer): SessionServer => ({
    renew: async (token): Promise<RenewAnswer> =>
        token.startsWith(RENEWAL) ? { kind: "renewed", tokens: tokens() } : real.renew(token),
    end: async (token) => (token.startsWith(RENEWAL) ? "ended" : real.end(token)),
});
