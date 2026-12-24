import { createUpdateCheck, isBelow, isOutdated } from "@shared/app-version";

test.each([
    ["1.0.0", "1.0.0", false],
    ["1.0.0", "1.0.1", true],
    ["1.9.0", "1.10.0", true],
    ["1.10.0", "1.9.0", false],
    ["2.0.0", "1.9.9", false],
    ["0.9.9", "1.0.0", true],
    ["", "1.0.0", false],
    ["1.0", "2.0.0", false],
])("%s below %s: %s", (version, minimum, below) => {
    expect(isBelow(version, minimum)).toBe(below);
});

test("only this app's own entry counts", () => {
    const list = { iphone: { minimum: "2.0.0" }, desktop: { minimum: "9.0.0" } };
    expect(isOutdated(list, "iphone", "1.0.0")).toBe(true);
    expect(isOutdated(list, "iphone", "2.0.0")).toBe(false);
    expect(isOutdated(list, "android", "1.0.0")).toBe(false);
});

test.each([
    ["no entry", {}],
    ["an empty minimum", { iphone: { minimum: "" } }],
    ["a number", { iphone: { minimum: 9 } }],
    ["not a full version", { iphone: { minimum: "9" } }],
    ["more than a version", { iphone: { minimum: "9.0.0-x" } }],
    ["an entry of another shape", { iphone: "9.0.0" }],
])("no limit: %s", (_, list) => {
    expect(isOutdated(list, "iphone", "1.0.0")).toBe(false);
});

test.each([
    ["a page", "<html>"],
    ["nothing", null],
    ["an array", [{ minimum: "9.0.0" }]],
])("not a list: %s", (_, list) => {
    expect(isOutdated(list, "iphone", "1.0.0")).toBeNull();
});

const old = { iphone: { minimum: "2.0.0" } };

test("only a clear answer changes anything", async () => {
    const ask = jest.fn<Promise<unknown>, []>();
    const check = createUpdateCheck({ app: "iphone", version: "1.0.0", ask });
    const changed = jest.fn();
    check.subscribe(changed);

    ask.mockRejectedValueOnce(new Error("offline"));
    expect(await check.check()).toBe(false);
    expect(check.outdated).toBe(false);

    ask.mockResolvedValueOnce(old);
    expect(await check.check()).toBe(true);
    expect(check.outdated).toBe(true);

    ask.mockResolvedValueOnce("<html>");
    expect(await check.check()).toBe(false);
    expect(check.outdated).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);

    ask.mockResolvedValueOnce({});
    expect(await check.check()).toBe(true);
    expect(check.outdated).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
});

test("asks once at a time", async () => {
    const ask = jest.fn(async () => old);
    const check = createUpdateCheck({ app: "iphone", version: "1.0.0", ask });
    await Promise.all([check.check(), check.check()]);
    expect(ask).toHaveBeenCalledTimes(1);
    await check.check();
    expect(ask).toHaveBeenCalledTimes(2);
});
