/** Files that go with a task of quick capture, with the real store. */
import { createStore } from "@/features/offline/store";
import { ApiError } from "@shared/api";
import { captureFiles } from "@shared/capture";
import type { Attachment } from "@shared/messages";

import { testCapture } from "./helpers/capture";

const file = (id: string): Attachment =>
    ({ id, name: `${id}.pdf`, mime: "application/pdf", size: 3 }) as Attachment;
const shared = {
    kind: "task" as const,
    text: "Opening hours",
    project: null,
    source: null,
    files: [file("a"), file("b")],
};
const settle = () => new Promise((done) => setTimeout(done, 20));

const running: { stop(): void }[] = [];
afterEach(() => running.splice(0).forEach((one) => one.stop()));

async function setup(db?: Parameters<typeof testCapture>[1]) {
    const attached: string[] = [];
    const net = { failing: {} as Record<string, ApiError> };
    const missed = jest.fn();
    const filesDone = jest.fn();
    const made = await testCapture(
        {
            async attach(taskId, { id }) {
                if (net.failing[id]) throw net.failing[id];
                attached.push(`${taskId}:${id}`);
            },
            onFilesMissed: (item, count, room) =>
                missed(item.text, count, ...(room ? [room] : [])),
            onFilesDone: filesDone,
        },
        db
    );
    running.push(made.capture);
    const held = () => captureFiles(createStore(made.db));
    return { ...made, attached, net, missed, filesDone, held };
}

test("the task is saved first, its files follow, and then nothing of it is kept", async () => {
    const { capture, sent, attached, missed, held, filesDone } = await setup();
    await capture.take(shared);
    expect(await held()).toEqual(["a", "b"]);
    await capture.save(() => false);
    await settle();
    expect(sent.map(({ text }) => text)).toEqual(["Opening hours"]);
    expect(attached).toEqual(["1:a", "1:b"]);
    expect(await held()).toEqual([]);
    expect(filesDone).toHaveBeenCalled();
    expect(missed).not.toHaveBeenCalled();
});

test("the connection goes in the middle: the rest follows later, and the task is one", async () => {
    const first = await setup();
    await first.capture.take(shared);
    first.net.failing = { b: new ApiError("offline") };
    await first.capture.save(() => false);
    await settle();
    expect(first.attached).toEqual(["1:a"]);
    expect(await first.held()).toEqual(["b"]);
    first.capture.stop();

    const again = await setup(first.db);
    await again.capture.onConnected();
    await settle();
    expect(again.attached).toEqual(["1:b"]);
    expect(again.sent).toEqual([]);
    expect(await again.held()).toEqual([]);
});

test("saved with no network: the task and its files go when there is one", async () => {
    const { capture, link, attached, held } = await setup();
    link.up = false;
    await capture.take(shared);
    await capture.save(() => false);
    await settle();
    expect(attached).toEqual([]);
    expect(await held()).toEqual(["a", "b"]);
    link.up = true;
    await capture.onConnected();
    await settle();
    expect(attached).toEqual(["1:a", "1:b"]);
});

test.each([401, 408, 429])("a %i is not a no: the file is sent later", async (status) => {
    const { capture, net, missed, held } = await setup();
    net.failing = { a: new ApiError("rejected", status) };
    await capture.take(shared);
    await capture.save(() => false);
    await settle();
    expect(missed).not.toHaveBeenCalled();
    expect(await held()).toEqual(["a", "b"]);
});

test("a file the server does not take is told, and the others are there", async () => {
    const { capture, net, attached, missed, held } = await setup();
    net.failing = { a: new ApiError("rejected", 413) };
    await capture.take(shared);
    await capture.save(() => false);
    await settle();
    expect(attached).toEqual(["1:b"]);
    expect(missed).toHaveBeenCalledWith("Opening hours", 1);
    expect(await held()).toEqual([]);
});

test("files alone are worth keeping, and what was half written waits behind them", async () => {
    const { capture, held } = await setup();
    await capture.change({ text: "Ask about the lift" });
    await capture.take({ ...shared, text: "" });
    expect(capture.get().draft).toMatchObject({ text: "", files: [{ id: "a" }, { id: "b" }] });
    expect(await held()).toEqual(["a", "b"]);
    // Two more, before the first is saved. Each waits behind the next.
    await capture.change({ text: "First" });
    await capture.take({ ...shared, files: [file("c")] });
    await capture.change({ text: "Second" });
    await capture.take({ ...shared, files: [file("d")] });
    expect((await held()).sort()).toEqual(["a", "b", "c", "d"]);
});

test("a file the server has no room for is said to be that (MIP-4251)", async () => {
    const { capture, net, missed } = await setup();
    await capture.take(shared);
    net.failing = {
        b: new ApiError("rejected", 413, false, false, true, "upload_storage"),
    };
    await capture.save(() => false);
    await settle();
    expect(missed).toHaveBeenCalledWith("Opening hours", 1, "full");
});
