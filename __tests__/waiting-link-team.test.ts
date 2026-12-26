/** A link that starts the app: the router opens it at once, and its team is looked up after that. */
import { act, renderHook } from "@testing-library/react-native";

import { keepLink, useWaitingLink } from "@/features/links/waiting-link";
import { holdInvitation, invitationShown } from "@/features/teams/invitation";
import type { AppLink } from "@shared/links";

const mockOpen = jest.fn();
const mockFollowed = jest.fn((_link: unknown) => false);
const mockScreen = jest.fn();
jest.mock("@/features/teams/open-in-team", () => ({
    openInItsTeam: (...args: unknown[]) => mockOpen(...args),
    followed: (link: unknown) => mockFollowed(link),
}));
jest.mock("@/features/links/open-screen", () => ({
    openScreen: (link: unknown) => mockScreen(link),
}));

const TASK: AppLink = { screen: "task", id: "57" };
/** The session is read, and then somebody is signed in or not. */
async function start(link: AppLink, routed: boolean, signedIn = true) {
    keepLink(link, routed);
    const { rerender } = await renderHook(
        ({ restoring, open }: { restoring: boolean; open: boolean }) =>
            useWaitingLink(restoring, open),
        { initialProps: { restoring: true, open: false } }
    );
    await rerender({ restoring: false, open: signedIn });
    if (!signedIn) await rerender({ restoring: false, open: true });
    await act(async () => jest.runOnlyPendingTimers());
}

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(() => {
    jest.clearAllMocks();
    invitationShown();
});

test("the router has it: it is not opened a second time, only its team is looked up", async () => {
    await start(TASK, true);
    expect(mockOpen.mock.calls).toEqual([[TASK, { shown: true }]]);
    expect(mockScreen).not.toHaveBeenCalled();
});

test("after a sign-in it is opened, unless its team takes care of it", async () => {
    await start(TASK, true, false);
    expect(mockScreen.mock.calls).toEqual([[TASK]]);
    mockFollowed.mockReturnValueOnce(true);
    await start(TASK, false);
    expect(mockScreen).toHaveBeenCalledTimes(1);
    expect(mockOpen).not.toHaveBeenCalled();
});

test("an invitation that was seen meanwhile does not open again", async () => {
    const link: AppLink = { screen: "invitation", token: "abc" };
    keepLink(link, false);
    invitationShown();
    await renderHook(() => useWaitingLink(false, true));
    await act(async () => jest.runOnlyPendingTimers());
    expect(mockScreen).not.toHaveBeenCalled();
    holdInvitation("abc");
    await start(link, false);
    expect(mockScreen).toHaveBeenCalledTimes(1);
});
