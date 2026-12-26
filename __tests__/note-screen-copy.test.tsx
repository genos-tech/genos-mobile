/** Which copy the note screen holds up, as the server's answers come in. */
import { act, renderHook } from "@testing-library/react-native";

import { RETRY_MS, useNoteCopy } from "@/features/notes/use-note-copy";
import type { NoteCopy } from "@shared/kept-notes";

/** Another screen in front of this one, and back. */
const mockFocus = { again: () => {} };
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        useFocusEffect: (run: () => (() => void) | undefined) =>
            useEffect(() => {
                let end = run();
                mockFocus.again = () => {
                    end?.();
                    end = run();
                };
                return () => end?.();
            }, [run]),
    };
});
const mockCopies = {
    read: jest.fn(),
    refresh: jest.fn(),
    current: jest.fn(),
    edited: jest.fn(async () => {}),
    left: jest.fn(),
};
const mockData = {
    noteCopies: mockCopies,
    notes: { subscribe: () => () => {}, isOffline: () => false },
};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
}));

const copy = (title: string): NoteCopy => ({ title, body: [], html: false, at: 1 });
const settle = () => act(async () => {});

beforeEach(() => {
    jest.resetAllMocks();
    mockCopies.edited.mockResolvedValue(undefined);
});

test("the device's copy first, then the newer one of the server", async () => {
    mockCopies.read.mockResolvedValueOnce(copy("Old")).mockResolvedValue(copy("New"));
    mockCopies.refresh.mockResolvedValue("kept");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.copy).toEqual(copy("New"));
});

test("a copy of a note that the server takes away leaves the screen", async () => {
    mockCopies.read.mockResolvedValueOnce(copy("Old")).mockResolvedValue(null);
    mockCopies.refresh.mockResolvedValue("gone");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.copy).toBeNull();
    expect(result.current.gone).toBe(true);
});

test("without an answer the copy stays", async () => {
    mockCopies.read.mockResolvedValue(copy("Old"));
    mockCopies.refresh.mockResolvedValue("failed");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.copy).toEqual(copy("Old"));
});

test("a note opened for the first time gets the copy that was fetched meanwhile", async () => {
    mockCopies.read.mockResolvedValueOnce(null).mockResolvedValue(copy("Fetched"));
    mockCopies.refresh.mockResolvedValue("kept");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.copy).toEqual(copy("Fetched"));
    expect(result.current.gone).toBe(false);
});

test("a request with no connection says offline before the live connection does", async () => {
    mockCopies.read.mockResolvedValue(copy("Old"));
    mockCopies.refresh.mockResolvedValue("offline");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.offline).toBe(true);
});

test("a request that did not arrive is tried again, so offline does not stick", async () => {
    jest.useFakeTimers();
    mockCopies.read.mockResolvedValue(copy("Old"));
    mockCopies.refresh.mockResolvedValueOnce("offline").mockResolvedValue("kept");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    expect(result.current.offline).toBe(true);
    await act(async () => jest.advanceTimersByTime(RETRY_MS));
    expect(result.current.offline).toBe(false);
    jest.useRealTimers();
});

test("what was read before the person wrote is not shown again", async () => {
    mockCopies.read.mockResolvedValue(copy("Old"));
    mockCopies.refresh.mockResolvedValue("held");
    const { result, unmount } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    await act(async () => result.current.edited());
    expect(result.current.copy).toBeNull();
    expect(mockCopies.edited).toHaveBeenCalledWith("personal", "1");

    // The page asks for what there is now.
    mockCopies.current.mockResolvedValue({ ...copy("New"), body: [{ type: "paragraph" }] });
    expect(await result.current.stored()).toEqual({
        title: "New",
        body: [{ type: "paragraph" }],
    });

    await unmount();
    expect(mockCopies.left).toHaveBeenCalledWith("personal", "1");
});

test("back on a note that was written in, nothing of it is kept until it is left", async () => {
    mockCopies.read.mockResolvedValue(copy("Old"));
    mockCopies.refresh.mockResolvedValue("held");
    const { result } = await renderHook(() => useNoteCopy("personal", "1"));
    await settle();
    await act(async () => result.current.edited());

    // The page is the same one, and says only once that it was written in.
    await act(async () => mockFocus.again());
    expect(mockCopies.left).toHaveBeenCalledTimes(1);
    expect(mockCopies.edited).toHaveBeenCalledTimes(2);
});
