import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createRef } from "react";
import { ActionSheetIOS, Pressable, Text } from "react-native";

import { Menu, type MenuHandle, type MenuItem } from "@/components/menu";

import { chooseFrom, menuChoices, subChoices } from "./helpers/menu";

const mockOpen = jest.fn();
jest.mock("expo", () => {
    const { createElement, useImperativeHandle } = jest.requireActual("react");
    return {
        ...jest.requireActual("expo"),
        requireNativeView: () =>
            function MockNativeMenu({ ref, ...props }: { ref: never }) {
                useImperativeHandle(ref, () => ({ open: mockOpen }));
                return createElement("NativeMenu", props);
            },
    };
});

const run = jest.fn();
const items: MenuItem[] = [
    { title: "Delete", icon: "trash", destructive: true, run: () => run("delete") },
    { title: "Open", icon: "circle", chosen: true, run: () => run("open") },
    { title: "Closed", icon: "checkmark.circle.fill", run: () => run("closed") },
];

beforeEach(() => jest.clearAllMocks());

test("what deletes stands last and apart, and each choice does its own thing", async () => {
    await render(
        <Menu label="Status" value="Open" items={items}>
            <Text>Open</Text>
        </Menu>
    );
    expect(menuChoices("Status")).toEqual(["Open", "Closed", "Delete"]);
    const { groups, name, value } = screen.getByLabelText("Status").props;
    expect(groups).toHaveLength(2);
    expect(groups[0][0]).toMatchObject({ chosen: true, icon: "circle" });
    expect([name, value]).toEqual(["Status", "Open"]);
    await chooseFrom("Status", "Closed");
    await chooseFrom("Status", "Delete");
    expect(run.mock.calls).toEqual([["closed"], ["delete"]]);
});

test("choices that change under an open menu do not change what a tap does", async () => {
    const menu = (all: MenuItem[]) => (
        <Menu label="Status" items={all}>
            <Text>Open</Text>
        </Menu>
    );
    const { rerender } = await render(menu(items));
    const [, , last] = screen.getByLabelText("Status").props.groups.flat();
    await rerender(menu([{ title: "Again", icon: "circle", run: () => run("again") }, ...items]));
    const tap = () =>
        fireEvent(screen.getByLabelText("Status"), "choose", { nativeEvent: { key: last.key } });
    await tap();
    expect(run.mock.calls).toEqual([["delete"]]);
    // Gone meanwhile: then nothing.
    await rerender(menu(items.slice(1)));
    await tap();
    expect(run).toHaveBeenCalledTimes(1);
});

test("the button shows that it is held, until its menu is closed", async () => {
    await render(
        <Menu label="Status" items={items}>
            {(pressed) => <Text>{pressed ? "held" : "free"}</Text>}
        </Menu>
    );
    const words = () => screen.getByText(/held|free/, { includeHiddenElements: true });
    expect(words()).toHaveTextContent("free");
    const press = (pressed: boolean) =>
        fireEvent(screen.getByLabelText("Status"), "pressed", { nativeEvent: { pressed } });
    await press(true);
    expect(words()).toHaveTextContent("held");
    await press(false);
    expect(words()).toHaveTextContent("free");
});

test("the row it stands in opens it, and does not take its taps", async () => {
    const ref = createRef<MenuHandle>();
    await render(
        <Pressable>
            <Menu ref={ref} label="Status" items={items}>
                <Text>Open</Text>
            </Menu>
        </Pressable>
    );
    // The touch goes to the innermost part that asks for it, so the row never hears of it.
    expect(screen.getByLabelText("Status").parent!.props.onStartShouldSetResponder()).toBe(true);
    const sheet = jest
        .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
        .mockImplementation(() => {});
    mockOpen.mockResolvedValue(true);
    await act(async () => ref.current!.open());
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(sheet).not.toHaveBeenCalled();
    // An older system cannot open it by itself.
    mockOpen.mockResolvedValue(false);
    await act(async () => ref.current!.open());
    expect(sheet.mock.calls[0]![0]).toMatchObject({ title: "Status" });
});

test("a choice can hold choices of its own, and each does its thing", async () => {
    await render(
        <Menu label="Comment" items={[{ title: "Keep for later…", items }]}>
            <Text>…</Text>
        </Menu>
    );
    expect(menuChoices("Comment")).toEqual(["Keep for later…"]);
    expect(subChoices("Comment", "Keep for later…")).toEqual(["Delete", "Open", "Closed"]);
    await chooseFrom("Comment", "Closed");
    expect(run.mock.calls).toEqual([["closed"]]);
});
