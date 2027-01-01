import { breakableAddress } from "@/features/session/breakable-address";

test("a line may break before the @ and before each dot of the domain", () => {
    const drawn = breakableAddress("mika.lund@example.co.jp");
    expect(drawn.split("\u200B")).toEqual(["mika.lund", "@example", ".co", ".jp"]);
    // Nothing is added or taken away but the break points.
    expect(drawn.replace(/\u200B/g, "")).toBe("mika.lund@example.co.jp");
});

test("what is no address stays as it is", () => {
    expect(breakableAddress("")).toBe("");
    expect(breakableAddress("mika")).toBe("mika");
});
