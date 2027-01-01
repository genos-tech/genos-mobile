/** A task's file goes up as every file does, and what was picked is not cleared away under it. */
import { openOutgoing } from "@/features/data/message-files";
import { session } from "@/features/session/session";
import { attachToTask } from "@/features/tasks/attach";
import * as pick from "@/platform/pick";
import { upload } from "@/platform/transfer";

jest.mock("@/features/session/session", () => ({
    api: null,
    session: { accessToken: jest.fn() },
}));
jest.mock("@/platform/servers", () => ({ servers: { api: "https://api.example.com" } }));
jest.mock("@/platform/transfer", () => ({ download: jest.fn(), upload: jest.fn() }));
jest.mock("@/platform/file-folder", () => ({ messageFiles: {} }));
jest.mock("@/platform/outgoing-folder", () => ({
    outgoingFiles: () => ({}),
    deleteOutgoingFiles: jest.fn(),
}));
jest.mock("@shared/outgoing", () => ({ createOutgoing: () => ({}) }));
jest.mock("expo-crypto", () => ({}));

const picked = { uri: "file:///cache/picked/a.jpg", name: "a.jpg", mime: "image/jpeg" };
const FILE = "c1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e";
const answers = (...all: { status: number; problem?: string }[]) => {
    for (const { status, problem = "" } of all) {
        jest.mocked(upload).mockReturnValueOnce({
            answer: Promise.resolve({ status, problem, body: "" }),
            cancel: () => {},
        });
    }
};
beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(session.accessToken).mockImplementation(async (options) =>
        options?.refused ? "second" : "first"
    );
});

test("it is sent by the app's transfer part, with the fields the route asks for", async () => {
    answers({ status: 401 }, { status: 201 });
    await attachToTask("7", picked, FILE);
    expect(jest.mocked(upload).mock.calls.map(([sent]) => sent.headers.Authorization)).toEqual([
        "Bearer first",
        "Bearer second",
    ]);
    expect(jest.mocked(upload).mock.calls[0]![0]).toMatchObject({
        url: "https://api.example.com/api/v2/task/attachment/",
        from: picked.uri,
        name: "a.jpg",
        field: "attached_file",
        fields: { task: "7", attachment_id: "-1", attached_type: "image/jpeg" },
    });
});

const sentIds = () => jest.mocked(upload).mock.calls.map(([sent]) => sent.fields!.correlation_id);

test("every try for one file brings its id", async () => {
    answers({ status: 0, problem: "network" }, { status: 201 });
    await expect(attachToTask("7", picked, FILE)).rejects.toMatchObject({ kind: "offline" });
    await attachToTask("7", picked, FILE);
    expect(sentIds()).toEqual([FILE, FILE]);
});

test("a file without an id the server reads is sent as before", async () => {
    answers({ status: 201 });
    await attachToTask("7", picked, "no-id");
    expect(jest.mocked(upload).mock.calls[0]![0].fields).toEqual({
        task: "7",
        attachment_id: "-1",
        attached_type: "image/jpeg",
    });
});

test("one added by an earlier try and taken off since is not an error", async () => {
    answers({ status: 410 }, { status: 410 });
    await attachToTask("7", picked, FILE);
    await expect(attachToTask("7", picked, "no-id")).rejects.toMatchObject({ kind: "rejected" });
});

test.each([
    [{ status: 0, problem: "network" }, "offline"],
    [{ status: 0, problem: "missing" }, "server"],
    [{ status: 413 }, "rejected"],
    [{ status: 500 }, "server"],
])("one that did not arrive says why: %o", async (answer, kind) => {
    answers(answer);
    await expect(attachToTask("7", picked, FILE)).rejects.toMatchObject({ kind });
});

test("another team's data opens while something is on its way: it is not cleared away", () => {
    const clear = jest.spyOn(pick, "discardAll").mockImplementation(() => {});
    const open = () => openOutgoing({} as never, {} as never, {} as never, false, () => {});
    const done = pick.keepPicked();
    const other = pick.keepPicked();
    open();
    done();
    done();
    open();
    expect(clear).not.toHaveBeenCalled();
    other();
    open();
    expect(clear).toHaveBeenCalledTimes(1);
});

test.each([
    [413, '{"category":"upload_storage"}', "rejected", "upload_storage"],
    [507, '{"code":"storage_full"}', "server", "storage_full"],
])("no room (%s) keeps its name", async (status, body, kind, code) => {
    jest.mocked(upload).mockReturnValueOnce({
        answer: Promise.resolve({ status, problem: "", body }),
        cancel: () => {},
    });
    await expect(attachToTask("7", picked, FILE)).rejects.toMatchObject({ kind, code });
});
