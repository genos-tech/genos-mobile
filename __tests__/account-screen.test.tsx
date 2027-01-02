import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, Linking } from "react-native";

import { AccountScreen } from "@/features/session/account-screen";

import { safetyOf } from "./helpers/safety";

const mockRouter = { push: jest.fn(), back: jest.fn() };
const mockGet = jest.fn();
jest.mock("expo-router", () => ({
    Color: {},
    useRouter: () => mockRouter,
    // The screen is in front: what it reads then is read once.
    useFocusEffect: (effect: () => void) =>
        jest.requireActual("react").useEffect(effect, [effect]),
    get router() {
        return mockRouter;
    },
}));
let mockPerson: object | null = null;
jest.mock("@/features/people/use-people", () => ({ usePerson: () => ({ person: mockPerson }) }));
let mockData: object = { status: "loading" };
jest.mock("@/features/data/data", () => ({
    useDataState: () => mockData,
    useNotSent: () => new Map(),
}));
jest.mock("@/features/session/session", () => ({
    api: { get: (path: string) => mockGet(path) },
    session: { signOut: jest.fn() },
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "u1", teamId: "t2", name: "Mika Lund", email: "mika@example.com" },
    }),
}));

test("who it is, the team of this phone, and the settings", async () => {
    mockGet.mockResolvedValue([
        { teamId: "t1", teamName: "Kiosk Works" },
        { teamId: "t2", teamName: "佐藤デザイン事務所" },
    ]);
    mockPerson = { status: "🏡 WFH", statusUntil: null };
    await render(<AccountScreen />);
    expect(screen.getByLabelText("Signed in as Mika Lund, mika@example.com")).toBeOnTheScreen();
    expect(screen.getByLabelText("Team, 佐藤デザイン事務所")).toBeOnTheScreen();
    // Both lead to a page under the sheet, which closes.
    await fireEvent.press(screen.getByRole("button", { name: /^Team/ }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenLastCalledWith("/team");
    await fireEvent.press(screen.getByRole("button", { name: /^Signed in as/ }));
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
    expect(mockRouter.push).toHaveBeenLastCalledWith("/person/u1?name=Mika%20Lund");
    await fireEvent.press(screen.getByRole("button", { name: "What I’m doing, 🏡 WFH" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/status");
    await fireEvent.press(screen.getByRole("button", { name: "Join or create a team" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/join-team");
    await fireEvent.press(screen.getByRole("button", { name: "Settings" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/settings");
});

test("a guest, who is not in the list, is not offered a status that they could not see", async () => {
    mockPerson = null;
    mockGet.mockResolvedValue([]);
    await render(<AccountScreen />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /^Status/ })).toBeNull();
});

test.each([false, true])(
    "with report and block %s, the blocked people are one row",
    async (on) => {
        mockGet.mockResolvedValue([]);
        const { safety } = await safetyOf({ on });
        mockData = { status: "ready", data: { safety } };
        await render(<AccountScreen />);
        const row = screen.queryByRole("button", { name: "Blocked people" });
        expect(row === null).toBe(!on);
        if (row) {
            await fireEvent.press(row);
            expect(mockRouter.push).toHaveBeenCalledWith("/blocked");
        }
        safety.stop();
        mockData = { status: "loading" };
    }
);

test("without a connection the team is left out", async () => {
    let fail = (_: Error) => {};
    mockGet.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await render(<AccountScreen />);
    expect(screen.getByLabelText("Team")).toBeOnTheScreen();
    await act(async () => fail(new Error("offline")));
    expect(screen.queryByLabelText(/^Team/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeOnTheScreen();
});

test("support is reached by mail, and without a mail app the address is shown to copy", async () => {
    mockGet.mockResolvedValue([]);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValueOnce(undefined);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(<AccountScreen />);
    const row = screen.getByRole("button", { name: "Contact support" });

    await fireEvent.press(row);
    expect(open).toHaveBeenCalledWith("mailto:genos.support@genosai.dev");
    expect(alert).not.toHaveBeenCalled();

    open.mockRejectedValueOnce(new Error("no mail app"));
    await fireEvent.press(row);
    await act(async () => {});
    expect(alert).toHaveBeenCalledWith(
        "genos.support@genosai.dev",
        expect.any(String),
        expect.arrayContaining([expect.objectContaining({ text: "Copy address" })])
    );
    open.mockRestore();
    alert.mockRestore();
});

test("the privacy policy and the terms are one tap away", async () => {
    mockGet.mockResolvedValue([]);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Privacy Policy" }));
    expect(open).toHaveBeenLastCalledWith("https://genosai.dev/privacy");
    await fireEvent.press(screen.getByRole("button", { name: "Terms of Service" }));
    expect(open).toHaveBeenLastCalledWith("https://genosai.dev/terms");
});

test("the connected AI apps are named, each once, and the row opens their page", async () => {
    mockPerson = null;
    mockGet.mockImplementation(async (path: string) =>
        path === "/api/v2/mcp/connections/"
            ? {
                  connections: [
                      { client: { name: "Claude" } },
                      { client: { name: "ChatGPT" } },
                      { client: { name: "Claude" } },
                  ],
              }
            : []
    );
    await render(<AccountScreen />);
    await act(async () => {});
    await fireEvent.press(screen.getByRole("button", { name: "AI apps, Claude, ChatGPT" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/settings?tab=aiApps");
});

test("with none connected the row says so, and one that could not be read says nothing", async () => {
    mockPerson = null;
    mockGet.mockImplementation(async (path: string) =>
        path === "/api/v2/mcp/connections/" ? { connections: [] } : []
    );
    const first = await render(<AccountScreen />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "AI apps, Not connected" })).toBeOnTheScreen();
    await first.unmount();
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    mockGet.mockRejectedValue(new Error("offline"));
    await render(<AccountScreen />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "AI apps" })).toBeOnTheScreen();
    spy.mockRestore();
});
