import { render } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { NotNotified } from "@/features/chat/not-notified";
import { useDataState } from "@/features/data/data";
import type { NonMembers } from "@shared/naming";

jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

const report: NonMembers = {
    scope: "channel",
    scopeId: "c1",
    scopeName: "Launch",
    users: [{ userId: "b", name: "Ben Okafor" }],
    canAdd: true,
};

async function heard(said: NonMembers) {
    let listener: (report: NonMembers) => void = () => {};
    const addMembers = jest.fn(async () => [] as string[]);
    const data = {
        addMembers,
        whenNotNotified: (next: typeof listener) => {
            listener = next;
            return () => {};
        },
    };
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data } as never);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(<NotNotified />);
    listener(said);
    const [title, body, buttons] = alert.mock.calls.at(-1)!;
    return { title, body, buttons: buttons as AlertButton[] | undefined, addMembers };
}

test("asks before adding, and adds only on that answer", async () => {
    const { title, body, buttons, addMembers } = await heard(report);
    expect([title, body]).toEqual(["Not notified", "Not in Launch: Ben Okafor."]);
    expect(buttons?.map((one) => one.text)).toEqual(["Not now", "Add to chat"]);
    expect(addMembers).not.toHaveBeenCalled();
    buttons![1]!.onPress!();
    expect(addMembers).toHaveBeenCalledWith(report);
});

test("someone who may not add is only told", async () => {
    const { buttons } = await heard({ ...report, canAdd: false });
    expect(buttons).toBeUndefined();
});
