import { forgetKeptFaces, keepFace, removeFaces } from "@/platform/push-faces";

const mockNative = {
    isBuilt: jest.fn(() => true),
    keepFace: jest.fn(async (_userId: string, _file: string) => {}),
    removeFaces: jest.fn(async () => true),
};
// Asked for when the file is read, before the line above has run.
jest.mock("expo", () => ({
    requireOptionalNativeModule: () => ({
        isBuilt: () => mockNative.isBuilt(),
        keepFace: (userId: string, file: string) => mockNative.keepFace(userId, file),
        removeFaces: () => mockNative.removeFaces(),
    }),
}));

beforeEach(() => {
    jest.clearAllMocks();
    mockNative.isBuilt.mockReturnValue(true);
    forgetKeptFaces();
});

test("a picture is copied once, and again when it is another one", () => {
    keepFace("ben", "file:///a.png");
    keepFace("ben", "file:///a.png");
    keepFace("ben", "file:///b.png");
    keepFace("ana", "file:///a.png");
    expect(mockNative.keepFace.mock.calls).toEqual([
        ["ben", "file:///a.png"],
        ["ben", "file:///b.png"],
        ["ana", "file:///a.png"],
    ]);
});

test("after a sign-out it is copied again", () => {
    keepFace("ben", "file:///a.png");
    forgetKeptFaces();
    keepFace("ben", "file:///a.png");
    expect(mockNative.keepFace).toHaveBeenCalledTimes(2);
});

test("a copy that failed is tried again", async () => {
    mockNative.keepFace.mockRejectedValueOnce(new Error("no space"));
    keepFace("ben", "file:///a.png");
    await Promise.resolve();
    await Promise.resolve();
    keepFace("ben", "file:///a.png");
    expect(mockNative.keepFace).toHaveBeenCalledTimes(2);
});

test("a build without notifications keeps no copies", () => {
    mockNative.isBuilt.mockReturnValue(false);
    keepFace("ben", "file:///a.png");
    expect(mockNative.keepFace).not.toHaveBeenCalled();
});

test("after the copies are thrown away, a picture shown again is copied again", async () => {
    keepFace("ben", "file:///a.png");
    await removeFaces();
    expect(mockNative.removeFaces).toHaveBeenCalled();
    keepFace("ben", "file:///a.png");
    expect(mockNative.keepFace).toHaveBeenCalledTimes(2);
});

test("a removal that fails does not stop what comes after it", async () => {
    mockNative.removeFaces.mockRejectedValueOnce(new Error("busy"));
    await expect(removeFaces()).resolves.toBeUndefined();
});
