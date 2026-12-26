import { fireEvent, render, screen } from "@testing-library/react-native";
import { TextInput } from "react-native";

import { FieldCard, TextField } from "@/components/text-field";
import { createTimes } from "@/i18n/time";

test("a tap on the name of a field, or beside it, begins to write in it", async () => {
    const focus = jest.spyOn(TextInput.prototype as { focus?: () => void }, "focus" as never);
    await render(
        <FieldCard>
            <TextField label="Name" value="Mika" />
            <TextField label="Job title" value="" />
        </FieldCard>
    );
    // The name is not read out by itself: the field has it.
    await fireEvent.press(screen.getByText("Job title", { includeHiddenElements: true }));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Name").props.value).toBe("Mika");
});

test("inside a sentence a day has no capital", () => {
    const words = { today: "Today", yesterday: "Yesterday", tomorrow: "Tomorrow" };
    const times = createTimes("en-GB", false, words);
    const now = new Date(2026, 5, 10, 12, 0).getTime();
    const next = new Date(2026, 5, 11, 9, 0).getTime();
    expect(times.ahead(next, now)).toBe("Tomorrow 9:00");
    expect(times.ahead(next, now, "inside")).toBe("tomorrow 9:00");
    expect(times.coming(now, now, "inside")).toBe("today");
    expect(times.coming(new Date(2026, 5, 12).getTime(), now, "inside")).toBe("Fri");
});
