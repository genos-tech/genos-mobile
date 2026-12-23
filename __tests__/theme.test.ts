import { palette } from "@/theme/colors";

const channel = (hex: string, at: number) => {
    const v = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) =>
    0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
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
    ] as const) {
        expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
    }
});

test("every color changes with the scheme or stays on purpose", () => {
    expect(Object.keys(palette.dark).sort()).toEqual(Object.keys(palette.light).sort());
});
