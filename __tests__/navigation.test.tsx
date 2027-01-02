import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Alert } from "react-native";

import { ErrorScreen } from "@/components/error-screen";
import { TABS } from "@/features/navigation/tabs";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";

import { clearBars } from "./helpers/bars";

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

beforeEach(async () => {
    await session.start(testGrant());
});

test("the app opens on chats", async () => {
    await renderRouter(app, { initialUrl: "/" });
    expect(screen).toHavePathname("/");
    expect(screen).toHaveSegments(["(tabs)", "(chats)"]);
});

test("a link to a task opens it, and its project can follow", async () => {
    await renderRouter(app, { initialUrl: "/task/57" });
    expect(screen).toHavePathname("/task/57");
    // Nothing on the device and no answer: the screen itself says so.
    expect(await screen.findByText("Couldn’t load the tasks")).toBeOnTheScreen();
    await act(async () => router.push("/project/3"));
    expect(screen).toHavePathname("/project/3");
});

test("a link to a chat opens it, in the tab of the chats", async () => {
    await renderRouter(app, { initialUrl: "/chat/abc-1" });
    expect(screen).toHavePathname("/chat/abc-1");
    expect(screen).toHaveSegments(["(tabs)", "(chats)", "chat", "[id]"]);
    expect(await screen.findByLabelText("Message")).toBeOnTheScreen();
    // The messages are upside down, which goes wrong under a clear bar.
    expect(clearBars()).toMatchObject({ Chat: false });
});

test("a thread begins below the bar, as its chat does", async () => {
    await renderRouter(app, { initialUrl: "/chat/abc-1" });
    await act(async () => router.push("/chat/abc-1/thread/m-1"));
    expect(clearBars()).toMatchObject({ Replies: false });
});

test("the flagged messages open over the chats, also with where to look in a chat", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/flagged"));
    expect(screen).toHaveSegments(["(tabs)", "(chats)", "flagged"]);
    expect(await screen.findByText("No flagged messages")).toBeOnTheScreen();
    await act(async () => router.push("/chat/abc-1?messageId=m-1"));
    expect(screen).toHavePathname("/chat/abc-1");
    expect(await screen.findByLabelText("Message")).toBeOnTheScreen();
    await act(async () => router.push("/remind?messageId=m-1"));
    expect(screen).toHavePathname("/remind");
});

test("an unknown link from outside opens the home screen", async () => {
    await renderRouter(app, { initialUrl: "/nothing/here" });
    expect(screen).toHavePathname("/");
});

test("an unknown route inside the app says so and leads home", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/nothing/here" as never));
    await fireEvent.press(screen.getByRole("button", { name: "Go to chats" }));
    expect(screen).toHavePathname("/");
});

test("a link to the quick capture route is not followed from outside", async () => {
    await renderRouter(app, { initialUrl: "/capture" });
    expect(screen).toHavePathname("/");
});

test("signed out, only sign-in can be opened, whatever the link says", async () => {
    await session.signOut();
    await renderRouter(app, { initialUrl: "/task/57" });
    expect(screen).toHavePathname("/sign-in");
    expect(screen.queryByText("Couldn’t load the tasks")).toBeNull();
});

test("the test session signs in, and signing out leads back", async () => {
    await session.signOut();
    await renderRouter(app, { initialUrl: "/" });
    await fireEvent.press(await screen.findByRole("button", { name: "Use a test session" }));
    expect(screen).toHaveSegments(["(tabs)", "(chats)"]);
    await act(async () => router.push("/account"));
    expect(screen.getByLabelText("Signed in as Mika Lund, mika@example.com")).toBeOnTheScreen();
    const asked = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    // Nothing is lost by one tap in the wrong place.
    expect(screen).toHavePathname("/account");
    const [title, , buttons] = asked.mock.calls.at(-1)!;
    expect(title).toBe("Sign out of Genos?");
    await act(async () => buttons!.find(({ text }) => text === "Sign out")!.onPress!());
    expect(screen).toHavePathname("/sign-in");
});

test("the error screen shows no detail and can try again", async () => {
    const retry = jest.fn();
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await renderRouter({
        index: () => <ErrorScreen error={new Error("secret detail")} retry={retry} />,
    });
    expect(screen.queryByText(/secret detail/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls.flat().join(" ")).not.toContain("secret detail");
    spy.mockRestore();
});

test("the four tabs are in the web app's order", () => {
    expect(TABS.map((tab) => tab.name)).toEqual(["inbox", "chats", "tasks", "notes"]);
});
