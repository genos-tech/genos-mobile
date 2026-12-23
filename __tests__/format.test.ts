import { format } from "@shared/format";

test("placeholders and plurals", () => {
    const template = "{count, plural, one {# task} other {# tasks}} for {name}";
    expect(format(template, { count: 1, name: "A" })).toBe("1 task for A");
    expect(format(template, { count: 3, name: "B" })).toBe("3 tasks for B");
});

test("a missing value leaves nothing behind", () => {
    expect(format("Hi {name}!", {})).toBe("Hi !");
});
