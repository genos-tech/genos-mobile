import { Settings } from "react-native";

import { holdInvitation } from "@/features/teams/invitation";
import { refused } from "@shared/app-session";
import type { Grant, RenewAnswer, SessionServer, Tokens } from "@shared/session";
import type { JoinRequest, NoWorkspace, TeamDoor } from "@shared/team-door";
import type { Team } from "@shared/teams";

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
        // One of `testTeams`, which only the simulator check has.
        teamId: process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" ? "test-team-1" : "test-team",
        name: "Mika Lund",
        email: "mika@example.com",
    },
});

/** The start of a person without a team: `/no-team`, `/no-team-starting`, `/no-team-waiting`... */
export const hasNoTeam = (path: unknown): boolean => String(path).startsWith("/no-team");

/** The ways into a team, for the pictures of the simulator check. */
export function testDoor(): TeamDoor | null {
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1") return null;
    const path = String(Settings.get("genosTestPath"));
    const reason: NoWorkspace = path === "/no-team-invited" ? "invite" : "had_team";
    const asked: JoinRequest[] = [
        { teamId: "test-team-5", name: "Harbour Tours", state: "waiting" },
        { teamId: "test-team-6", name: "佐藤デザイン事務所", state: "declined" },
    ];
    return {
        start: () =>
            path === "/no-team-starting"
                ? new Promise(() => {})
                : Promise.resolve({ kind: "refused", reason }),
        find: async () => ({
            id: "test-team-4",
            name: "Harbour Tours",
            email: "harbour-tours-x7k2qp@teams.genosai.dev",
            picture: "",
        }),
        invitation: async (token) => ({ token, name: "Harbour Tours", email: "mika@example.com" }),
        accept: async () => null,
        ask: async () => "asked",
        requests: async () => (path === "/no-team-waiting" ? asked : []),
        create: async () => null,
    };
}

/** What the person can choose from, for the pictures of the simulator check. */
export const testTeams = (): Promise<Team[]> | null =>
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1"
        ? Promise.resolve(
              (hasNoTeam(Settings.get("genosTestPath"))
                  ? []
                  : [
                        { id: "test-team-1", name: "Kiosk Works", guest: false },
                        {
                            id: "test-team-2",
                            name: "Lindholm Museum, visitor services",
                            guest: false,
                        },
                        { id: "test-team-3", name: "佐藤デザイン事務所", guest: true },
                    ]
              ).map((team) => ({ ...team, picture: "", ownerId: "", created: null }))
          )
        : null;

/** The step of signing in that the simulator job wants a picture of. */
export function testFlow(path: unknown): Partial<SignInFlow> {
    if (path === "/two-step") return { pending: "test", passkeyStep: true };
    if (path === "/sign-in-error") return { refused: refused("credentials") };
    // The link of an invitation was tapped.
    if (path === "/sign-in-invited") holdInvitation("test");
    // The passkey's and Apple's button, and the step before a new account: a test session has no
    // server to ask.
    if (path === "/sign-in-apple") return { apple: true, passkey: true };
    // Apple's answer for an account with no email address.
    if (path === "/apple-no-address") return { apple: true, refused: refused("apple-no-address") };
    if (path === "/apple-account") {
        const email = "k3x9q@privaterelay.appleid.com";
        return { apple: true, signup: { token: "test", email, name: "Mika Lund" } };
    }
    return {};
}

/** Answers for test sessions itself and leaves every other one to the real server. */
export const withTestSessions = (real: SessionServer): SessionServer => ({
    renew: async (token): Promise<RenewAnswer> =>
        token.startsWith(RENEWAL) ? { kind: "renewed", tokens: tokens() } : real.renew(token),
    end: async (token) => (token.startsWith(RENEWAL) ? "ended" : real.end(token)),
});

/** The connected AI apps, for the pictures of the simulator check. */
export const testAiApps = (): Promise<string[]> | null =>
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1"
        ? Promise.resolve(Settings.get("genosTestAiApps") === "none" ? [] : ["Claude", "ChatGPT"])
        : null;
