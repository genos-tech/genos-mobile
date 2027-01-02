import { placeMenu } from "@/features/chat/menu-place";

const screen = { top: 70, bottom: 830, above: 52, below: 420 };
const place = (row: number | null, message = 80, over = {}) =>
    placeMenu({ ...screen, row, message, ...over });

test("a message with room above and below stays where it is", () => {
    const { top, height, toRow } = place(200);
    expect({ top, height }).toEqual({ top: 200, height: 80 });
    expect(toRow(200)).toBe(0);
});

test("the first and the last one on the screen move only as far as needed", () => {
    // Below the reactions: 70 + 52 + 10.
    expect(place(90).top).toBe(132);
    expect(place(90).toRow(90)).toBe(-42);
    // Above the menu: 830 - 420 - 10 - 80.
    expect(place(700).top).toBe(320);
    expect(place(700).toRow(700)).toBe(380);
});

test("a long message is cut to the room there is, and comes from the part that was seen", () => {
    const { top, height, toRow } = place(-500, 1400);
    expect({ top, height }).toEqual({ top: 132, height: 268 });
    expect(toRow(-500)).toBe(70 - 132);
});

test("with a menu taller than the screen the message is still told, and the rest scrolls", () => {
    expect(place(400, 300, { below: 900 })).toMatchObject({ top: 132, height: 96 });
    expect(place(400, 40, { below: 900 })).toMatchObject({ top: 132, height: 40 });
});

test("with large words more of the message is shown, but never most of the room", () => {
    expect(place(400, 600, { below: 900, scale: 2 }).height).toBe(192);
    expect(place(400, 600, { below: 900, scale: 5 }).height).toBe(342);
});

test("without a row it stands as near to the thumb as it can", () => {
    expect(place(null).top).toBe(320);
});
