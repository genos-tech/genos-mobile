import {
    HUMAN_CHECK_URL,
    humanCheckPage,
    isHumanCheckAddress,
    parseHumanCheck,
    readSiteKey,
} from "@shared/human-check";

test.each([
    [HUMAN_CHECK_URL, true, true],
    ["https://genosai.dev/workspace", true, false],
    ["https://challenges.cloudflare.com/x", true, false],
    ["about:blank", true, false],
    ["https://challenges.cloudflare.com/x", false, true],
    ["https://challenges.cloudflare.com.example.test/x", false, false],
    ["about:srcdoc", false, true],
    ["https://genosai.dev/", false, false],
    ["javascript:alert(1)", false, false],
])("the check's view: %s in the page itself (%s) loads: %s", (url, top, allowed) => {
    expect(isHumanCheckAddress(url, top)).toBe(allowed);
});

test.each([
    [JSON.stringify({ type: "token", token: "t" }), { type: "token", token: "t" }],
    [JSON.stringify({ type: "expired", token: "t" }), { type: "expired" }],
    [JSON.stringify({ type: "failed" }), { type: "failed" }],
    [JSON.stringify({ type: "token", token: "" }), null],
    [JSON.stringify({ type: "token", token: "t".repeat(3000) }), null],
    [JSON.stringify({ type: "other" }), null],
    ["null", null],
    ["{", null],
    [7, null],
])("a message from the check: %s", (data, expected) => {
    expect(parseHumanCheck(data)).toEqual(expected);
});

test("only something that looks like a site key turns the check on", () => {
    expect(readSiteKey("1x00000000000000000000AA")).toBe("1x00000000000000000000AA");
    for (const value of [undefined, null, "", "short", '1x000000"</script><script>']) {
        expect(readSiteKey(value)).toBeNull();
    }
});

test("the page holds the options and nothing of the person", () => {
    const look = { dark: true, compact: false, language: "ja" };
    const page = humanCheckPage("1x00000000000000000000AA", look);
    expect(page).toContain('"theme":"dark"');
    expect(page).toContain('"size":"flexible"');
    expect(page).toContain('"language":"ja"');
    expect(page).not.toMatch(/password|email/i);
});
