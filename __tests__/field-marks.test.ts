import { fieldStyles } from "@/features/chat/rich-field";
import { palette, spacing } from "@/theme";

// The field asks the app's data for emoji pictures; nothing here has any.
jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "starting" }) }));

// The usual text size, and the largest the system offers, as React Native says it.
const SIZES = [1, 3.571];
// "10." in the system font at the body size, rounded up.
const TEN = 26;

/** The left edge of each mark, by the library's drawing on iOS (`LayoutManagerExtension.mm`). */
test.each(SIZES)("no list mark starts left of the field at text size %s", (scale) => {
    const { ul, ol, ulCheckbox } = fieldStyles(palette.light, scale);
    const starts = {
        bullet: ul!.marginLeft! - ul!.bulletSize!,
        number: ol!.marginLeft! - (TEN * scale) / 2,
        box: ulCheckbox!.marginLeft!,
    };
    for (const start of Object.values(starts)) expect(start).toBeGreaterThanOrEqual(0);
});

// The sent message draws a symbol of 20 points (1.7 times that at the accessibility sizes), whose
// square is about 16. The library's box is a square of the size it is given.
test.each([
    [1, 16],
    [3.571, 27.2],
])("the box of the field is as large as the sent one at text size %s", (scale, size) => {
    expect(fieldStyles(palette.light, scale).ulCheckbox!.boxSize).toBe(size);
});

test("a # name has no ground in the field, as in a sent message", () => {
    const { mention } = fieldStyles(palette.light, 1);
    const marks = mention as Record<string, { backgroundColor?: unknown }>;
    expect(marks["#"]!.backgroundColor).toBe("transparent");
    expect(marks["@"]!.backgroundColor).toBe(palette.light.accentSubtle);
});

test.each(SIZES)("the words of a list start where they did at text size %s", (scale) => {
    const { ul, ol, ulCheckbox } = fieldStyles(palette.light, scale);
    expect(ul!.marginLeft! + ul!.gapWidth!).toBeCloseTo(8 * scale + spacing.sm);
    expect(ol!.marginLeft! + ol!.gapWidth!).toBeCloseTo(26 * scale + spacing.sm);
    expect(ulCheckbox!.marginLeft! + ulCheckbox!.gapWidth!).toBe(spacing.sm + 4);
});
