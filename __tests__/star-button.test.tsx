/** A star shows where it was tapped, and nothing looks saved that was not. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, Pressable, Text } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { useStar } from "@/features/find/use-stars";
import { ApiError } from "@shared/api";
import { createFavorites } from "@shared/favorites";
import type { Found } from "@shared/find";

jest.mock("expo-router", () => ({ useFocusEffect: () => {} }));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

function Star({ kind }: { kind: "project" | "milestone" }) {
    const star = useStar({ kind, id: 7, taskId: "70" });
    return star ? (
        <Pressable accessibilityRole="button" onPress={star.toggle}>
            <Text>{star.on ? "starred" : "not starred"}</Text>
        </Pressable>
    ) : null;
}

const FOUND: Record<string, Found> = {
    project: { kind: "project", id: "7", title: "" },
    milestone: {
        kind: "task",
        id: "70",
        displayId: "MIP-1",
        title: "Opening day",
        status: null,
        milestone: true,
        project: "Demo",
    },
};

async function show(kind: "project" | "milestone") {
    const server = { on: false, down: false, asked: [] as unknown[] };
    const write = (which: string) => async (id: number, on: boolean) => {
        if (server.down) throw new ApiError("offline");
        server.asked.push([which, id, on]);
        server.on = on;
    };
    const favorites = createFavorites({
        store: { mark: async () => null, setMark: async () => {} },
        load: async () => {
            if (server.down) throw new ApiError("offline");
            return server.on ? [FOUND[kind]!] : [];
        },
    });
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            find: {
                favorites,
                stars: { project: write("project"), milestone: write("milestone") },
            },
        },
    } as unknown as DataState);
    await render(<Star kind={kind} />);
    return { server, favorites };
}

const tap = () => act(async () => void fireEvent.press(screen.getByRole("button")));

test.each(["project", "milestone"] as const)(
    "a %s is starred and unstarred, and the list of favorites has it",
    async (kind) => {
        const { server, favorites } = await show(kind);
        await tap();
        expect(screen.getByText("starred")).toBeOnTheScreen();
        expect(favorites.get()).toEqual([FOUND[kind]]);
        await tap();
        expect(screen.getByText("not starred")).toBeOnTheScreen();
        expect(server.asked).toEqual([
            [kind, 7, true],
            [kind, 7, false],
        ]);
        expect(favorites.get()).toEqual([]);
    }
);

test("without a connection it says so, and the star goes back", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { server } = await show("project");
    server.down = true;
    await tap();
    expect(screen.getByText("not starred")).toBeOnTheScreen();
    expect(alert).toHaveBeenCalledWith("You’re offline. Try again when you’re connected.");
});
