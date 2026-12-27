import { format } from "@shared/format";

test("placeholders and plurals", () => {
    const template = "{count, plural, one {# task} other {# tasks}} for {name}";
    expect(format(template, { count: 1, name: "A" })).toBe("1 task for A");
    expect(format(template, { count: 3, name: "B" })).toBe("3 tasks for B");
});

test("a missing value leaves nothing behind", () => {
    expect(format("Hi {name}!", {})).toBe("Hi !");
});

test("a message with Arabic's plural forms takes the one of the number", () => {
    const template =
        "{count, plural, one {واحدة} two {اثنتان} few {# مهام} many {# مهمة} other {# مهمة أخرى}}";
    const said = (count: number) => format(template, { count });
    expect([1, 2, 3, 10, 103].map(said)).toEqual([
        "واحدة",
        "اثنتان",
        "3 مهام",
        "10 مهام",
        "103 مهام",
    ]);
    expect([11, 99, 111].map(said)).toEqual(["11 مهمة", "99 مهمة", "111 مهمة"]);
    // No form for none: the general one.
    expect([0, 100, 102].map(said)).toEqual(["0 مهمة أخرى", "100 مهمة أخرى", "102 مهمة أخرى"]);
});
