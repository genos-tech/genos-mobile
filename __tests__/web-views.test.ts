/**
 * With app-bound domains listed (`app.config.ts`), iOS takes scripts and messages from a web view
 * that does not say it stays within them (MIP-3847). So every web view of the app says it.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { HUMAN_CHECK_URL } from "@shared/human-check";
import { pageUrl } from "@shared/web-part";

import config from "../app.config";

const root = path.join(__dirname, "..");
const sources = ["src", "shared"].flatMap((folder) =>
    readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
        .filter((name) => /\.tsx?$/.test(name))
        .map((name) => {
            const file = path.join(folder, name);
            return [file, readFileSync(path.join(root, file), "utf8")] as const;
        })
);
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
const listed = (config.ios?.infoPlist?.WKAppBoundDomains ?? []) as string[];

const views = sources.filter(([, text]) => /from "react-native-webview"/.test(text));

test("the web views of the app are these", () => {
    expect(views.map(([file]) => file).sort()).toEqual([
        "src/platform/human-check.tsx",
        "src/platform/web-part.tsx",
    ]);
    // A DOM component is a web view of its own, which could not be told.
    expect(sources.filter(([, text]) => /^["']use dom["']/m.test(text))).toEqual([]);
});

test.each(views)("%s: every web view stays within the listed domains", (_, text) => {
    const elements = count(text, /^\s*<WebView\b/gm);
    expect(elements).toBeGreaterThan(0);
    if (listed.length === 0) return;
    expect(count(text, /^\s*limitsNavigationsToAppBoundDomains$/gm)).toBe(elements);
});

test("the pages the web views start on are under a listed domain", () => {
    if (listed.length === 0) return;
    for (const url of [HUMAN_CHECK_URL, pageUrl("/")]) {
        const { hostname } = new URL(url);
        expect(listed.some((one) => hostname === one || hostname.endsWith(`.${one}`))).toBe(true);
    }
});
