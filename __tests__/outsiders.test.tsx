import { act, renderHook } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { useDataState, type DataState } from "@/features/data/data";
import { useOutsiders } from "@/features/tasks/use-outsiders";
import type { ProjectProfile } from "@shared/project-profile";

jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

const project = {
    name: "Kiosk",
    teamId: "team",
    archived: false,
    external: false,
    members: [{ userId: "me", name: "Me", role: "editor" }],
} as unknown as ProjectProfile;
const cat = { userId: "cat", name: "Cat" };

const add = jest.fn();
const assign = jest.fn();
const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
const buttons = () => alert.mock.calls.at(-1)?.[2] as AlertButton[];

beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { projectAdmin: { add } },
    } as unknown as DataState);
});

async function ask(who = "me") {
    const { result } = await renderHook(() => useOutsiders(who));
    result.current.ask(7, project, cat, assign);
}

describe("giving a task to somebody who is not in the project", () => {
    it("asks first, and does nothing before the answer or on Cancel", async () => {
        await ask();
        expect(alert.mock.calls[0]![0]).toBe("Add Cat to Kiosk and assign?");
        expect(buttons().map((one) => one.text)).toEqual(["Cancel", "Add and assign"]);
        expect(buttons()[0]!.onPress).toBeUndefined();
        expect(add).not.toHaveBeenCalled();
        expect(assign).not.toHaveBeenCalled();
    });

    it("adds them, and only then gives them the task", async () => {
        add.mockResolvedValue("done");
        await ask();
        await act(async () => buttons()[1]!.onPress!());
        expect(add).toHaveBeenCalledWith({ id: 7, teamId: "team", name: "Kiosk" }, [cat]);
        expect(assign).toHaveBeenCalled();
    });

    it("gives no task when they could not be added, and says so", async () => {
        add.mockResolvedValue("refused");
        await ask();
        await act(async () => buttons()[1]!.onPress!());
        expect(assign).not.toHaveBeenCalled();
        expect(alert.mock.calls.at(-1)![0]).toBe("Not added");
    });

    it("gives the task when they were in the project already", async () => {
        add.mockResolvedValue("refused");
        const load = jest.fn().mockResolvedValue({ ...project, members: [{ userId: "cat" }] });
        jest.mocked(useDataState).mockReturnValue({
            status: "ready",
            data: { projectAdmin: { add }, projectProfiles: { load } },
        } as unknown as DataState);
        await ask();
        await act(async () => buttons()[1]!.onPress!());
        expect(assign).toHaveBeenCalled();
    });

    it("tells who may not add people to ask a member, with nothing to confirm", async () => {
        await ask("stranger");
        expect(alert).toHaveBeenCalledWith(
            "Cat is not in Kiosk",
            "Ask a project member to add them."
        );
    });
});
