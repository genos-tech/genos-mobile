import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { useDataState } from "@/features/data/data";
import { GifScreen } from "@/features/gif/gif-screen";
import { pickGif } from "@/features/gif/pick";
import { TYPING_MS } from "@/features/gif/use-gif-search";
import { ApiError } from "@shared/api";
import { gifAddress, type GifPage, readGifs, stillOf } from "@shared/gif";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({
    Color: {},
    useRouter: () => mockRouter,
    get router() {
        return mockRouter;
    },
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
const mockAsked: string[] = [];
jest.mock("@/features/files/use-files", () => ({
    useFile: (address: string) => {
        mockAsked.push(address);
        return { status: "loading", done: null };
    },
}));
let mockStill = false;
jest.mock("@/platform/reduced-motion", () => ({ useReducedMotion: () => mockStill }));

beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockAsked.length = 0;
    mockStill = false;
});
afterEach(() => jest.useRealTimers());

const pass = (ms = 0) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

const answer = (ids: string[], next = "") => ({
    results: ids.map((id) => ({
        id,
        title: `${id} GIF`,
        url: `https://media.giphy.com/media/${id}/giphy.gif`,
        previewUrl: `https://media.giphy.com/media/${id}/200w.gif?cid=1`,
        width: 480,
        height: 270,
    })),
    next,
});

function server(search: (query: string, offset?: string) => Promise<unknown>) {
    const gifs = jest.fn(
        async (query: string, offset?: string): Promise<GifPage> =>
            readGifs(await search(query, offset))
    );
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data: { gifs } } as never);
    return gifs;
}

const result = (name: string) => screen.queryByRole("button", { name: `${name} GIF` });
const type = (text: string) => fireEvent.changeText(screen.getByLabelText("Search GIFs"), text);

test("an answer that is not the route's gives nothing, and odd rows are left out", () => {
    expect(readGifs(null)).toEqual({ gifs: [], next: "" });
    const rows = [{ id: "a" }, { id: "b", url: "u" }, { id: "b", url: "u" }, null];
    expect(readGifs({ results: rows, next: 24 })).toEqual({
        gifs: [{ id: "b", title: "", url: "u", preview: "u", width: 0, height: 0 }],
        next: "",
    });
});

test("the address carries the size, as the web writes it", () => {
    const url = "https://media.giphy.com/media/a/giphy.gif?cid=1";
    expect(gifAddress({ url, width: 480, height: 270 })).toBe(`${url}#size=480x270`);
    expect(gifAddress({ url, width: 0, height: 270 })).toBe(url);
    expect(stillOf("https://m.giphy.com/a/200w.gif?cid=1")).toBe(
        "https://m.giphy.com/a/200w_s.gif?cid=1"
    );
    expect(stillOf("https://m.giphy.com/a/giphy.gif")).toBe("https://m.giphy.com/a/giphy_s.gif");
    expect(stillOf("/media/test-gif-1.gif")).toBe("/media/test-gif-1.gif");
});

test("opens with what is popular; a search asks once the typing stops", async () => {
    const gifs = server(async (query) => answer(query ? ["yes"] : ["trend"]));
    await render(<GifScreen />);
    await pass();
    expect(result("trend")).toBeOnTheScreen();
    expect(screen.getByText("Powered by GIPHY")).toBeOnTheScreen();
    await type("y");
    await type("ye");
    await type("yes ");
    await pass(TYPING_MS - 1);
    expect(gifs).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(gifs).toHaveBeenLastCalledWith("yes");
    expect(gifs).toHaveBeenCalledTimes(2);
    expect(result("yes")).toBeOnTheScreen();
    expect(result("trend")).toBeNull();
});

test("a tap gives the GIF back and closes; swiping away chooses nothing", async () => {
    server(async () => answer(["a"]));
    const chosen = pickGif();
    const view = await render(<GifScreen />);
    await pass();
    await fireEvent.press(result("a")!);
    await expect(chosen).resolves.toMatchObject({ id: "a", width: 480 });
    expect(mockRouter.back).toHaveBeenCalled();
    await view.unmount();

    const none = pickGif();
    const again = await render(<GifScreen />);
    await again.unmount();
    await expect(none).resolves.toBeNull();
});

test("the end of the grid asks for the next page, once", async () => {
    const gifs = server(async (_, offset) => (offset ? answer(["b", "a"]) : answer(["a"], "24")));
    await render(<GifScreen />);
    await pass();
    const list = screen.getByTestId("gifs");
    await fireEvent(list, "endReached");
    await fireEvent(list, "endReached");
    await pass();
    expect(gifs).toHaveBeenCalledTimes(2);
    expect(gifs).toHaveBeenLastCalledWith("", "24");
    expect(result("b")).toBeOnTheScreen();
});

test("says when the server has no GIF search, when offline, and lets one try again", async () => {
    let fail: unknown = new ApiError("server", 503);
    server(async () => {
        if (fail) throw fail;
        return answer([]);
    });
    await render(<GifScreen />);
    await pass();
    expect(screen.getByText("GIF search isn’t set up on this server.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

    fail = new ApiError("offline", undefined, false, true);
    await type("a");
    await pass(TYPING_MS);
    expect(screen.getByText("No connection. The search needs one.")).toBeOnTheScreen();
    fail = null;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await pass(TYPING_MS);
    expect(screen.getByText("No GIFs found")).toBeOnTheScreen();
});

test("with less movement asked for, the pictures stand still", async () => {
    mockStill = true;
    server(async () => answer(["a"]));
    await render(<GifScreen />);
    await pass();
    expect(mockAsked).toContain("https://media.giphy.com/media/a/200w_s.gif?cid=1");
    expect(mockAsked.some((address) => address.endsWith("200w.gif?cid=1"))).toBe(false);
});

// A form sheet sizes its list natively: with a third sibling the list is laid over the search.
test("the sheet holds one header that stays a view, and then the list", async () => {
    server(async () => answer(["a"]));
    const view = await render(<GifScreen />);
    await pass();
    const { children } = view.toJSON() as unknown as {
        children: { type: string; props: { collapsable?: boolean } }[];
    };
    const [header, list, ...more] = children;
    expect(header?.props.collapsable).toBe(false);
    expect(list?.type).toBe("RCTScrollView");
    expect(more).toEqual([]);
});
