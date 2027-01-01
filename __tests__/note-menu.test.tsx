/** The note screen's one bar: the screen's buttons, the app's actions and the page's. */
import { fireEvent, render, screen } from "@testing-library/react-native";

import { noteToolbar } from "@/features/notes/note-menu";
import { en } from "@/i18n/en";
import type { Bar } from "@shared/web-part";

jest.mock("expo-router", () => {
    const { bars } = jest.requireActual("./helpers/task-bars");
    return { Stack: bars() };
});

const words = en.notes.file;
const bar: Bar = {
    title: "",
    buttons: [{ id: "a/ask", label: "Ask AI about this note", icon: "ai" }],
    menu: [
        [
            { id: "b/copyNoteLink", label: "Copy link", icon: "link" },
            { id: "b/moveToFolder", label: "Web move", icon: "folder" },
            { id: "b/newNote", label: "Web new note", icon: "compose" },
        ],
        [{ id: "b/deleteNote", label: "Web delete", icon: "delete", danger: true }],
    ],
};
const acts = {
    rights: { move: true, remove: true, export: true, importBeside: true },
    move: jest.fn(),
    share: jest.fn(),
    importBeside: jest.fn(),
    importing: false,
    remove: jest.fn(),
    deleting: false,
};
const items = () => screen.queryAllByRole("menuitem").map((one) => one.props.accessibilityLabel);

test("the page's actions and the app's stand in one menu, none of them twice", async () => {
    const press = jest.fn();
    await render(noteToolbar({ bar, press, acts, words, more: "More", own: [null] }));
    expect(items()).toEqual([
        words.move,
        words.share,
        words.import,
        "Ask AI about this note",
        "Copy link",
        words.delete,
    ]);
    await fireEvent.press(screen.getByRole("menuitem", { name: "Copy link" }));
    expect(press).toHaveBeenCalledWith("b/copyNoteLink");
    await fireEvent.press(screen.getByRole("menuitem", { name: words.delete }));
    expect(acts.remove).toHaveBeenCalled();
});

test("a person who may only read gets no action that changes the note", async () => {
    const rights = {
        move: false,
        remove: false,
        export: true,
        importBeside: false,
    };
    await render(
        noteToolbar({
            bar: null,
            press: jest.fn(),
            acts: { ...acts, rights },
            words,
            more: "More",
            own: [],
        })
    );
    expect(items()).toEqual([words.share]);
});

test("before anything is known there is no menu, only the screen's buttons", async () => {
    await render(
        noteToolbar({
            bar: null,
            press: jest.fn(),
            acts: { ...acts, rights: null },
            words,
            more: "More",
            own: [{ icon: "star", label: "Star", run: jest.fn() }],
        })
    );
    expect(screen.getByRole("button", { name: "Star" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
});
