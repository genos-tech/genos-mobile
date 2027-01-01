import { render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";

import { TakingShape } from "@/components/loading/taking-shape";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useReducedMotion } from "@/platform/reduced-motion";
import {
    BREATH_MS,
    LOADING_SHAPES,
    type LoadingShape,
    pageShape,
    startedAgo,
    SWEEP_MS,
} from "@shared/loading-shape";
import {
    boardPage,
    dashboardPage,
    descriptionPage,
    notePage,
    projectSetupPage,
    settingsPage,
} from "@shared/web-address";

jest.mock("@/platform/reduced-motion", () => ({ useReducedMotion: jest.fn(() => false) }));
// The library hands its animations to the system: this keeps them where a test can read them.
jest.mock("react-native-reanimated", () => ({
    __esModule: true,
    default: { View: jest.requireActual("react-native").View },
    cubicBezier: () => "ease-in-out",
}));

const reader = { teamId: "t1", language: "ja" };
let said: jest.SpyInstance;

beforeEach(() => {
    said = jest
        .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
        .mockImplementation(() => {});
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(useReducedMotion).mockReturnValue(false);
});

test.each<[string, LoadingShape]>([
    [notePage("personal", "1", reader), "note"],
    [notePage("task", "2", reader), "note"],
    [notePage("chat", "3", reader), "note"],
    [descriptionPage(4, "5", reader), "description"],
    [boardPage(4, reader), "board"],
    [projectSetupPage(4, reader), "settings"],
    [dashboardPage(reader), "dashboard"],
    [settingsPage(reader), "settings"],
    [settingsPage(reader, "account"), "settings"],
])("%s takes the shape of its screen: %s", (path, shape) => {
    expect(pageShape(path)).toBe(shape);
});

test("a motion starts where the clock says, so the app and its web page move together", () => {
    const now = 1_800_000_000_123;
    expect(startedAgo(SWEEP_MS, now)).toBe(-(now % SWEEP_MS));
    expect(startedAgo(BREATH_MS, now)).toBeLessThanOrEqual(0);
    expect(startedAgo(BREATH_MS, now)).toBeGreaterThan(-BREATH_MS);
});

/** The mark stands at 74% of the height: an outline has to end above it on a small phone. */
test.each(Object.entries(LOADING_SHAPES))(
    "the %s outline leaves room for the mark",
    (_, lines) => {
        const height = lines.reduce((sum, line) => sum + line.height + line.after, 18);
        expect(height).toBeLessThanOrEqual(410);
    }
);

test("a waiting screen says so, shows the mark, and the light runs on every bar", async () => {
    await render(<TakingShape shape="note" />);

    expect(screen.getByTestId("loading-note").props.accessibilityState).toEqual({ busy: true });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
    expect(said).toHaveBeenCalledWith("Loading", { queue: true });
    expect(screen.getAllByTestId("light", { includeHiddenElements: true })).toHaveLength(
        LOADING_SHAPES.note.length
    );
    const mark = screen.getByTestId("breathing-mark", { includeHiddenElements: true });
    expect(StyleSheet.flatten(mark.props.style)).toMatchObject({
        animationDuration: BREATH_MS,
        animationIterationCount: "infinite",
    });
});

test("with Reduce Motion on, nothing moves", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await render(<TakingShape shape="board" />);

    expect(screen.queryByTestId("light", { includeHiddenElements: true })).toBeNull();
    const mark = screen.getByTestId("breathing-mark", { includeHiddenElements: true });
    expect(StyleSheet.flatten(mark.props.style)).not.toHaveProperty("animationName");
});

test("only a list that is the whole screen carries the mark", async () => {
    const first = await render(<ListSkeleton />);
    expect(screen.queryByTestId("breathing-mark", { includeHiddenElements: true })).toBeNull();
    await first.unmount();

    const second = await render(<TaskSkeleton rows={3} />);
    expect(screen.queryByTestId("breathing-mark", { includeHiddenElements: true })).toBeNull();
    await second.unmount();

    await render(<ListSkeleton screen />);
    expect(screen.getByTestId("breathing-mark", { includeHiddenElements: true })).toBeTruthy();
});
