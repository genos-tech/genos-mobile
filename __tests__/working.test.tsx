import { act, render, screen } from "@testing-library/react-native";

import { HOLDS_FOR_MS, SHOWS_AFTER_MS, WorkingHost } from "@/features/working/working-host";
import { working } from "@/features/working/working";

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const blocker = () => screen.queryByTestId("working", { includeHiddenElements: true });

/** A wait that the test ends. */
function wait() {
    let done!: () => void;
    let fail!: (error: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
        done = resolve;
        fail = reject;
    });
    return { promise, done, fail };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("takes the taps at once, says what it does within a blink, and goes", async () => {
    await render(<WorkingHost />);
    const server = wait();
    let going!: Promise<void>;
    await act(async () => {
        going = working("deleting", () => server.promise);
    });
    expect(blocker()?.props.pointerEvents).toBe("auto");
    expect(screen.queryByText("Deleting…")).toBeNull();
    await pass(SHOWS_AFTER_MS);
    expect(screen.getByText("Deleting…")).toBeTruthy();
    await act(async () => {
        server.done();
        await going;
    });
    expect(blocker()).toBeNull();
});

test("gives the screen back when the server hangs", async () => {
    await render(<WorkingHost />);
    const server = wait();
    await act(async () => void working("saving", () => server.promise));
    await pass(HOLDS_FOR_MS);
    expect(blocker()?.props.pointerEvents).toBe("none");
    expect(screen.getByText("Saving…")).toBeTruthy();
    await act(async () => server.done());
});

test("goes when it fails, and the caller hears it", async () => {
    await render(<WorkingHost />);
    const server = wait();
    let going!: Promise<string>;
    await act(async () => {
        going = working("working", () => server.promise).then(
            () => "done",
            (error: Error) => error.message
        );
    });
    await act(async () => server.fail(new Error("refused")));
    await expect(going).resolves.toBe("refused");
    expect(blocker()).toBeNull();
});
