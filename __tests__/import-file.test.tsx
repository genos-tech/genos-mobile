/** "Import a file": what was picked becomes a note and opens; what cannot says why. */
import { act, renderHook } from "@testing-library/react-native";
import { Alert } from "react-native";

import { useImportFile } from "@/features/notes/import-file";
import { openScreen } from "@/features/links/open-address";
import { bytesOf, pickFiles, sizeOf } from "@/platform/pick";
import { NoteRefused } from "@shared/note-actions";

const mockImport = jest.fn();
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({
        status: "ready",
        data: {
            notes: { get: () => ({ value: { folders: [{ id: 5, section: "team" }] } }) },
            noteActions: { importFile: mockImport },
        },
    }),
}));
jest.mock("@/features/links/open-address", () => ({ openScreen: jest.fn() }));
jest.mock("@/platform/pick", () => ({
    pickFiles: jest.fn(),
    bytesOf: jest.fn(async () => new Uint8Array([65])),
    discard: jest.fn(),
    sizeOf: jest.fn(() => 1),
    keepPicked: () => () => {},
}));

const file = (name: string) => ({ uri: `file:///picked/${name}`, name, mime: "text/markdown" });
const run = async (folder: number | null) => {
    const { result } = await renderHook(() => useImportFile());
    await act(() => result.current.run(folder));
};

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

test("one file lands in the folder that is open, and its note opens", async () => {
    jest.mocked(pickFiles).mockResolvedValue([file("Plan.md")]);
    mockImport.mockResolvedValue("12");
    await run(5);
    expect(mockImport).toHaveBeenCalledWith(
        { name: "Plan.md", bytes: new Uint8Array([65]) },
        "Untitled",
        5,
        true
    );
    expect(openScreen).toHaveBeenCalledWith({ screen: "note", id: "12", kind: "personal" });
    expect(bytesOf).toHaveBeenCalledTimes(1);
    expect(Alert.alert).not.toHaveBeenCalled();
});

test("a file that cannot be a note is named with the reason, and nothing opens", async () => {
    jest.mocked(pickFiles).mockResolvedValue([file("photo.png")]);
    mockImport.mockRejectedValue(new NoteRefused("notText"));
    await run(null);
    expect(Alert.alert).toHaveBeenCalledWith(
        "Couldn’t import",
        expect.stringContaining("photo.png: This isn’t a text file.")
    );
    expect(openScreen).not.toHaveBeenCalled();
});

test("a file that is too large is not read", async () => {
    jest.mocked(pickFiles).mockResolvedValue([file("huge.md")]);
    jest.mocked(sizeOf).mockReturnValueOnce(3_000_000_000);
    await run(null);
    expect(bytesOf).not.toHaveBeenCalled();
    expect(mockImport).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
        "Couldn’t import",
        expect.stringContaining("The file is too large.")
    );
});

test("choosing nothing does nothing", async () => {
    jest.mocked(pickFiles).mockResolvedValue([]);
    await run(null);
    expect(mockImport).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
});
