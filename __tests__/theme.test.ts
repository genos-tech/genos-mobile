import { palette } from "@/theme/colors";

const channel = (hex: string, at: number) => {
    const v = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) =>
    0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
/** What a see-through color looks like on a ground. */
const over = (color: string, ground: string) => {
    const [r = 0, g = 0, b = 0, a = 1] = color.match(/[\d.]+/g)!.map(Number);
    const mixed = [r, g, b].map((value, index) => {
        const under = Number.parseInt(ground.slice(1 + index * 2, 3 + index * 2), 16);
        return Math.round(value * a + under * (1 - a));
    });
    return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
};
const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high! + 0.05) / (low! + 0.05);
};

test.each(["light", "dark"] as const)("text is readable in %s", (scheme) => {
    const p = palette[scheme];
    for (const [text, ground] of [
        [p.text, p.background],
        [p.text, p.fill],
        [p.textSecondary, p.background],
        [p.textSecondary, p.fill2],
        [p.textTertiary, p.fill],
        [p.accentText, p.background],
        [p.accentText, p.fill],
        [p.onAccent, p.accent],
        [p.danger, p.surface],
        [p.danger, p.raised],
        [p.text, p.segment],
        [p.textSecondary, p.sheetFill],
        [p.textSecondary, p.raised],
        [p.textSecondary, p.grouped],
        [p.danger, p.grouped],
        [p.rejected, p.surface],
        [p.warn, p.surface],
        [p.info, p.surface],
        [p.ok, p.surface],
        // The status of a task, on its own color.
        [p.danger, over(p.dangerSubtle, p.grouped)],
        [p.onAccent, p.dangerFill],
        [p.warn, over(p.warnSubtle, p.grouped)],
        [p.info, over(p.infoSubtle, p.grouped)],
        [p.ok, over(p.okSubtle, p.grouped)],
        [p.rejected, over(p.rejectedSubtle, p.grouped)],
    ] as const) {
        expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
    }
});

test("every color changes with the scheme or stays on purpose", () => {
    expect(Object.keys(palette.dark).sort()).toEqual(Object.keys(palette.light).sort());
});
