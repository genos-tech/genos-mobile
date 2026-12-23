import { clean } from "@/platform/log";

test("only numbers, yes/no and short codes are written", () => {
    expect(
        clean({
            status: 401,
            offline: true,
            name: "TypeError",
            email: "person@example.com",
            token: "x".repeat(60),
            text: "see you at five",
            nested: { a: 1 },
        })
    ).toEqual({
        status: 401,
        offline: true,
        name: "TypeError",
        email: "[removed]",
        token: "[removed]",
        text: "[removed]",
        nested: "[removed]",
    });
});
