/** Join a team or create one: what the person sees for each answer. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { TeamEntry } from "@/features/teams/team-entry";
import { holdInvitation, waitingInvitation } from "@/features/teams/invitation";
import { ApiError } from "@shared/api";
import type { TeamDoor } from "@shared/team-door";

jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "loading" }) }));

const ID = "5f0c8a52-93b7-4f0e-9a53-0d6c2b1e7f48";
const INVITED = "https://genosai.dev/accept-invite?token=abc";
const account = { userId: "u1", teamId: "t1", name: "Mika", email: "mika@example.com" };
const kiosk = {
    id: ID,
    name: "Kiosk Works",
    email: "kiosk-works-x@teams.genosai.dev",
    picture: "",
};
const member = (id: string) => ({ id, name: id, guest: false, picture: "" });

async function setup(over: Partial<TeamDoor> = {}, teams = [member("t1")]) {
    const door = {
        start: jest.fn(),
        requests: jest.fn(),
        find: jest.fn(async () => kiosk),
        invitation: jest.fn(async () => ({
            token: "abc",
            name: "Kiosk Works",
            email: "Mika@Example.com",
        })),
        accept: jest.fn(async () => "t7"),
        ask: jest.fn(async () => "asked" as const),
        create: jest.fn(async () => "t9"),
        ...over,
    } satisfies TeamDoor;
    const onTeam = jest.fn(async () => {});
    const add = jest.fn();
    const requests = { all: [], look: () => {}, add };
    await render(
        <TeamEntry
            door={door}
            account={account}
            teams={teams as never}
            requests={requests}
            onTeam={onTeam}
        />
    );
    return { door, onTeam, add };
}
const field = () => screen.getByLabelText("Team ID or invitation link");
const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
async function look(text: string) {
    await fireEvent.changeText(field(), text);
    await press("Find team");
}

test("the team is shown before anything is sent, and the request stays on the screen", async () => {
    const { door, add, onTeam } = await setup();
    await look(ID);
    expect(screen.getByLabelText("Kiosk Works")).toBeOnTheScreen();
    // The address the machine made for the team helps nobody to know it.
    expect(screen.queryByText(kiosk.email)).toBeNull();
    expect(screen.getByText(/owner has to agree/)).toBeOnTheScreen();
    expect(door.ask).not.toHaveBeenCalled();
    await press("Ask to join");
    expect(door.ask).toHaveBeenCalledWith({ id: ID, name: "Kiosk Works" });
    expect(add).toHaveBeenCalledWith({ teamId: ID, name: "Kiosk Works", state: "waiting" });
    expect(field().props.value).toBe("");
    expect(onTeam).not.toHaveBeenCalled();
});

test("an invitation is taken at once, whatever the case of its address", async () => {
    const { door, onTeam } = await setup();
    await look(INVITED);
    await press("Join team");
    await waitFor(() => expect(onTeam).toHaveBeenCalledWith("t7"));
    expect(door.ask).not.toHaveBeenCalled();
});

test("a tapped invitation is shown at once, and taken only when the person says so", async () => {
    holdInvitation("abc");
    const { door, onTeam } = await setup();
    expect(await screen.findByLabelText("Kiosk Works, You are invited")).toBeOnTheScreen();
    expect(door.invitation).toHaveBeenCalledTimes(1);
    expect(door.invitation).toHaveBeenCalledWith("abc");
    expect(door.accept).not.toHaveBeenCalled();
    expect(waitingInvitation()).toBeNull();
    await press("Join team");
    await waitFor(() => expect(onTeam).toHaveBeenCalledWith("t7"));
});

test("one that is tapped while the screen is up takes the place of what was there", async () => {
    const { door } = await setup({ invitation: jest.fn(async () => null) });
    await press("Create");
    await act(async () => holdInvitation("old"));
    expect(await screen.findByText(/not valid any more/)).toBeOnTheScreen();
    expect(door.invitation).toHaveBeenCalledWith("old");
    expect(field().props.value).toBe("https://genosai.dev/accept-invite?token=old");
});

test.each<[string, string, Partial<TeamDoor>, RegExp]>([
    ["nothing", "", {}, /Enter a team ID/],
    ["something else", "Kiosk Works", {}, /not a team ID/],
    ["an unknown ID", ID, { find: async () => null }, /No team has this ID/],
    ["the open team", ID, { find: async () => ({ ...kiosk, id: "t1" }) }, /you are in now/],
    ["an old invitation", INVITED, { invitation: async () => null }, /not valid any more/],
    [
        "someone else's invitation",
        INVITED,
        { invitation: async () => ({ token: "abc", name: "K", email: "ben@example.com" }) },
        /is for ben@example.com/,
    ],
    [
        "no connection",
        ID,
        {
            find: async () => {
                throw new ApiError("offline");
            },
        },
        /cannot be reached/,
    ],
])("%s says what is wrong, and what was put in stays", async (_, text, over, says) => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    await setup(over);
    await look(text);
    expect(screen.getByText(says)).toBeOnTheScreen();
    expect(field().props.value).toBe(text);
    expect(screen.queryByRole("button", { name: "Ask to join" })).toBeNull();
    // It goes once the person changes something.
    await fireEvent.changeText(field(), `${text}x`);
    expect(screen.queryByText(says)).toBeNull();
    spy.mockRestore();
});

test("a team the person is in is opened, not asked", async () => {
    const { door, onTeam } = await setup({}, [member("t1"), member(ID)]);
    await look(ID);
    await press("Open");
    expect(onTeam).toHaveBeenCalledWith(ID);
    expect(door.ask).not.toHaveBeenCalled();
});

test("let in meanwhile: it opens", async () => {
    const { onTeam } = await setup({ ask: async () => "member" });
    await look(ID);
    await press("Ask to join");
    expect(onTeam).toHaveBeenCalledWith(ID);
});

test("while it looks, the field waits, so that the answer is for what it says", async () => {
    await setup({ find: () => new Promise(() => {}) });
    await look(ID);
    expect(field().props.editable).toBe(false);
});

test("creating: a taken name says so and stays, and the sample data can be left out", async () => {
    const create = jest
        .fn<Promise<string | null>, [string, boolean]>()
        .mockResolvedValueOnce(null)
        .mockResolvedValue("t9");
    const { onTeam } = await setup({ create });
    await press("Create");
    await fireEvent(screen.getByRole("switch", { name: "Sample data" }), "valueChange", false);
    await fireEvent.changeText(screen.getByLabelText("Team name"), "Kiosk Works");
    await press("Create team");
    expect(screen.getByText(/taken or cannot be used/)).toBeOnTheScreen();
    expect(screen.getByLabelText("Team name").props.value).toBe("Kiosk Works");
    await press("Create team");
    expect(create.mock.calls).toEqual([
        ["Kiosk Works", false],
        ["Kiosk Works", false],
    ]);
    expect(onTeam).toHaveBeenCalledWith("t9");
});

test("a second press while it is on its way sends nothing more", async () => {
    const create = jest.fn(() => new Promise<string | null>(() => {}));
    await setup({ create });
    await press("Create");
    await fireEvent.changeText(screen.getByLabelText("Team name"), "Kiosk Works");
    await press("Create team");
    await fireEvent(screen.getByLabelText("Team name"), "submitEditing");
    expect(create).toHaveBeenCalledTimes(1);
});
