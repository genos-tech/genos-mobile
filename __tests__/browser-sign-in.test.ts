import { createHash, randomBytes } from "node:crypto";

import { type BrowserAttempt, startAttempt } from "@shared/browser-sign-in";

const random = {
    hex: (bytes: number) => randomBytes(bytes).toString("hex"),
    sha256: async (text: string) => createHash("sha256").update(text).digest("base64"),
};
const code = "c".repeat(43);
const back = (attempt: BrowserAttempt, query = `code=${code}&state=${attempt.state}`) =>
    `dev.genosai.app:/oauth?${query}`;

test("the challenge is the hash of the secret, which never leaves with the browser", async () => {
    const attempt = await startAttempt(random);
    expect(attempt.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const answer = attempt.read(back(attempt));
    expect(answer?.code).toBe(code);
    const hash = createHash("sha256").update(answer!.verifier).digest("base64url");
    expect(hash).toBe(attempt.challenge);
    expect(answer!.verifier).toMatch(/^[a-f0-9]{64}$/);
    expect(attempt.state).not.toBe(answer!.verifier);
});

test("two attempts share nothing", async () => {
    const [one, two] = await Promise.all([startAttempt(random), startAttempt(random)]);
    expect(one.state).not.toBe(two.state);
    expect(one.read(back(two))).toBeNull();
});

test.each<[string, (attempt: BrowserAttempt) => string]>([
    ["another state", (a) => back(a, `code=${code}&state=x${a.state}`)],
    ["no state", (a) => back(a, `code=${code}`)],
    ["a cancelled sign-in", (a) => back(a, `error=access_denied&state=${a.state}`)],
    ["two codes", (a) => back(a, `code=${code}&state=${a.state}&code=${"d".repeat(43)}`)],
    ["a code of another form", (a) => back(a, `code=../x&state=${a.state}`)],
    ["another address", (a) => `https://example.test/oauth?code=${code}&state=${a.state}`],
    ["a longer address", (a) => `dev.genosai.app:/oauth/x?code=${code}&state=${a.state}`],
])("not taken: %s", async (_, address) => {
    const attempt = await startAttempt(random);
    expect(attempt.read(address(attempt))).toBeNull();
});

test("an answer is read once", async () => {
    const attempt = await startAttempt(random);
    expect(attempt.read(back(attempt))).not.toBeNull();
    expect(attempt.read(back(attempt))).toBeNull();
});
