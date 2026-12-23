import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { ErrorScreen } from "@/components/error-screen";

const app = "./src/app";

test("the app opens on chats", async () => {
    await renderRouter(app, { initialUrl: "/" });
    expect(screen).toHavePathname("/");
    expect(screen).toHaveSegments(["(tabs)", "(chats)"]);
});

test.each([
    ["/task/57", "Reference 57"],
    ["/note/9?kind=task", "Reference 9"],
    ["/chat/abc-1", "Reference abc-1"],
])("a link to %s arrives on that screen", async (url, text) => {
    await renderRouter(app, { initialUrl: url });
    expect(screen.getByText(text)).toBeOnTheScreen();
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
