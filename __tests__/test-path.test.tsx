import { render } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { router } from "expo-router";
import { Settings } from "react-native";

import { useTestPath } from "@/features/navigation/test-path";
import { hasNoTeam } from "@/features/session/test-session";

jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() } }));
const mockOpenFile = jest.fn(async (..._: string[]) => {});
jest.mock("@/features/files/use-files", () => ({ useOpenFile: () => mockOpenFile }));
// The device's preferences have no native side in a test.
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));

function Probe() {
    useTestPath(true);
    return null;
}

const open = async (path: string, check: string | undefined) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = check;
    jest.mocked(Settings.get).mockReturnValue(path);
    await render(<Probe />);
    jest.advanceTimersByTime(5000);
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(router.push).mockClear();
    mockOpenFile.mockClear();
});
afterEach(() => {
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
    jest.useRealTimers();
});

test("the simulator build opens the screen it was asked for", async () => {
    await open("/capture", "1");
    expect(router.push).toHaveBeenCalledWith("/capture");
});

test.each([
    "/notes",
    "/notes/mine?folder=2",
    "/note/test-note-1?kind=personal",
    "/note/test-note-2?kind=personal",
    "/tasks",
    "/project/1",
    "/task/test-task-214",
])("and %s", async (path) => {
    await open(path, "1");
    expect(router.push).toHaveBeenCalledWith(path);
});

test("for the store, a task is opened from the Tasks tab", async () => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = "1";
    jest.mocked(Settings.get).mockImplementation((key) =>
        key === "genosTestStore" ? "1" : "/task/test-task-214"
    );
    await render(<Probe />);
    jest.advanceTimersByTime(5000);
    expect(router.navigate).toHaveBeenCalledWith("/tasks");
    expect(router.push).toHaveBeenCalledWith("/task/test-task-214");
});

test("it opens a file of the chat over the chat", async () => {
    await open("/open-picture", "1");
    expect(router.push).toHaveBeenCalledWith("/chat/test-chat-2");
    const [address, name] = mockOpenFile.mock.calls[0]!;
    expect([address, name]).toEqual(["/media/test-chat-kiosks.png", "kiosk-versions.png"]);
});

test.each([
    ["/capture", undefined],
    ["/open-picture", undefined],
    ["/somewhere-else", "1"],
])("nothing opens for %s with the check %s", async (path, check) => {
    await open(path, check);
    expect(router.push).not.toHaveBeenCalled();
    expect(mockOpenFile).not.toHaveBeenCalled();
});

const source = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

/** The addresses a script asks for, with the words of the loop each one stands in. */
function asked(file: string): string[] {
    const loops: Record<string, string[]> = {};
    return source(file)
        .split("\n")
        .flatMap((line) => {
            const loop = line.match(/^\s*for (\w+) in (.+); do$/);
            if (loop) loops[loop[1]!] = loop[2]!.split(" ");
            const found = line.matchAll(/(?:-genosTestPath"?,? |\bopen\()("[^"]*"|\/[^\s")]*)/g);
            return [...found].flatMap(([, quoted]) => filled(quoted!.replace(/"/g, ""), loops));
        });
}

/** `/call-$sheet` and `?commentId=${one#*:}`, once for each word of their loop. */
function filled(address: string, loops: Record<string, string[]>): string[] {
    const variable = address.match(/\$\{?(\w+)(#\*:)?\}?/);
    if (!variable) return [address];
    const [whole, name, afterColon] = variable;
    // Left as it is when no loop gives it, so that the test names it.
    return (loops[name!] ?? [whole]).map((word) =>
        address.replace(whole, afterColon ? word.split(":")[1]! : word)
    );
}

/**
 * The addresses of `test-path.ts`, read as text: exporting the list would keep the invented ids in a
 * release's bundle.
 */
function screens(): string[] {
    const code = source("src/features/navigation/test-path.ts");
    const list = code.match(/^const SCREENS = \[$([\s\S]*?)^\] as const;$/m)![1]!;
    const files = code.match(/^const FILES = \{$([\s\S]*?)^\} as const;$/m)![1]!;
    return [
        ...[...list.matchAll(/^\s*"([^"]*)",$/gm)].map(([, one]) => one!),
        ...[...files.matchAll(/^\s*(\w+):/gm)].map(([, one]) => `/open-${one}`),
    ];
}

// A screen missing here only shows in the picture job, an hour later.
test.each([
    "scripts/simulator-check.sh",
    "scripts/store-pictures.sh",
    "scripts/touch/TouchTests.swift",
])("the app can open every address that %s asks for", (file) => {
    const atStart = ["session/session.ts", "session/test-session.ts", "update/update.ts"]
        .map((one) => source(`src/features/${one}`))
        .join("");
    const opened = screens();
    const addresses = asked(file);
    expect(addresses.length).toBeGreaterThan(0);
    expect(
        addresses.filter(
            (one) => !opened.includes(one) && !hasNoTeam(one) && !atStart.includes(`"${one}"`)
        )
    ).toEqual([]);
});
