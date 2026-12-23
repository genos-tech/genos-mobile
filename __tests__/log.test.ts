import { clean } from "@/platform/log";

test("only numbers, yes/no and short codes are written", () => {
    expect(
        clean({
            status: 401,
            offline: true,
            name: "TypeError",
            code: "FORBIDDEN",
            user: "Sample",
            phone: "090-0000-0000",
            email: "person@example.com",
            token: "x".repeat(60),
            text: "see you at five",
            nested: { a: 1 },
        })
    ).toEqual({
        status: 401,
        offline: true,
        name: "TypeError",
        code: "FORBIDDEN",
        user: "[removed]",
        phone: "[removed]",
        email: "[removed]",
        token: "[removed]",
        text: "[removed]",
        nested: "[removed]",
    });
});
