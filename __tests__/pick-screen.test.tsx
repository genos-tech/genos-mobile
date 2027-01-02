import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { openPick, type PickRequest } from "@/features/pick/pick";
import { PickScreen } from "@/features/pick/pick-screen";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => {
    const { bars } = jest.requireActual("./helpers/task-bars");
    return { Stack: bars(), useRouter: () => mockRouter, Color: {} };
});
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);

beforeEach(() => jest.clearAllMocks());

const onPick = jest.fn();
const ask = (names: string[], over: Partial<PickRequest> = {}) =>
    openPick(mockRouter as never, {
        title: "Priority",
        options: names.map((name, index) => ({
            key: String(index),
            name,
            shown: <Text>{name}</Text>,
            selected: index === 1,
        })),
        onPick,
        ...over,
    });
const row = (name: string) => screen.getByRole("button", { name });

test("the one that is set is ticked, and another one is picked once", async () => {
    ask(["High", "Normal", "Low"]);
    expect(mockRouter.push).toHaveBeenCalledWith("/pick");
    await render(<PickScreen />);
    expect(row("Normal")).toBeSelected();
    expect(row("Low")).not.toBeSelected();
    await fireEvent.press(row("Low"));
    await fireEvent.press(row("High"));
    expect(onPick.mock.calls).toEqual([["2"]]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("a tap on the one that is set only closes the sheet", async () => {
    ask(["High", "Normal"]);
    await render(<PickScreen />);
    await fireEvent.press(row("Normal"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
});

test("a long list of people is searched, a short one has no field", async () => {
    const names = Array.from({ length: 12 }, (_, index) => `Person ${index + 1}`);
    ask(names, { search: "Search people", people: true });
    const view = await render(<PickScreen />);
    await fireEvent.changeText(screen.getByLabelText("Search people"), "son 12");
    expect(screen.queryByRole("button", { name: "Person 1" })).toBeNull();
    expect(row("Person 12")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Search people"), "nobody");
    expect(screen.getByText("No people found")).toBeOnTheScreen();
    await view.unmount();

    ask(["Ben", "Mika"], { search: "Search people" });
    await render(<PickScreen />);
    expect(screen.queryByLabelText("Search people")).toBeNull();
});

test("with nothing to choose from it says why, under its own title", async () => {
    ask([], { none: "Your projects are not here yet." });
    await render(<PickScreen />);
    expect(screen.getByText("Your projects are not here yet.")).toBeOnTheScreen();
});

test("people are searched however few they are", async () => {
    ask(["Ben", "Mika"], { search: "Search people", people: true });
    await render(<PickScreen />);
    await fireEvent.changeText(screen.getByLabelText("Search people"), "mi");
    expect(screen.queryByRole("button", { name: "Ben" })).toBeNull();
    expect(row("Mika")).toBeOnTheScreen();
});

test("each part stands under its heading, also when the search leaves one", async () => {
    openPick(mockRouter as never, {
        title: "Assignee",
        search: "Search people",
        people: true,
        options: [
            { key: "me", name: "Me", shown: <Text>Me</Text>, part: "In this project" },
            { key: "ben", name: "Ben", shown: <Text>Ben</Text>, part: "Not in this project" },
        ],
        onPick,
    });
    await render(<PickScreen />);
    const headings = () =>
        screen.getAllByRole("header").map((one) => one.props.accessibilityLabel);
    expect(headings()).toEqual(["In this project, 1", "Not in this project, 1"]);
    await fireEvent.changeText(screen.getByLabelText("Search people"), "ben");
    expect(headings()).toEqual(["Not in this project, 1"]);
});

test("where several are ticked, one that has to be asked about closes the sheet", async () => {
    openPick(mockRouter as never, {
        title: "Assignee",
        multiple: true,
        options: [
            { key: "me", name: "Me", shown: <Text>Me</Text> },
            { key: "ben", name: "Ben", shown: <Text>Ben</Text>, leaves: true },
        ],
        onPick,
    });
    await render(<PickScreen />);
    await fireEvent.press(row("Me"));
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(row("Ben"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls).toEqual([["me"], ["ben"]]);
});
