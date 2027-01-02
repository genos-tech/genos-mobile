import { readFileSync } from "node:fs";

import appConfig from "../app.config";
import { dependencies, devDependencies } from "../package.json";

test("every dependency is pinned to one exact version", () => {
    for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
        expect(`${name}@${version}`).toMatch(/@\d+\.\d+\.\d+$/);
    }
});

test("a release refuses the switches that exist for tests", () => {
    jest.isolateModules(() => {
        process.env.APP_VARIANT = "production";
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK = "1";
        expect(() => jest.requireActual("../app.config")).toThrow(/must not be set for a release/);
        delete process.env.APP_VARIANT;
        delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
    });
});

test("a build refuses a human check key that is none", () => {
    jest.isolateModules(() => {
        process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = "not a key";
        expect(() => jest.requireActual("../app.config")).toThrow(/does not look like/);
        delete process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
    });
});

test("a build refuses a store page that is not in a store", () => {
    const config = (page: string) => {
        jest.isolateModules(() => {
            process.env.EXPO_PUBLIC_STORE_PAGE = page;
            jest.requireActual("../app.config");
        });
    };
    try {
        expect(() => config("https://apps.apple.com.example.com/app/id1")).toThrow(/store/);
        expect(() => config("http://apps.apple.com/app/id1")).toThrow(/store/);
        expect(() => config("https://apps.apple.com/app/genos/id123?mt=8")).not.toThrow();
    } finally {
        delete process.env.EXPO_PUBLIC_STORE_PAGE;
    }
});

test("a local build uses its own identifier, never the App Store one", () => {
    expect(appConfig.ios?.bundleIdentifier).toBe("dev.genosai.app.dev");
});

// Libraries with native code must be the versions this Expo SDK was built with, also the ones
// that only another library pulls in: a newer one can break the Xcode build.
test("every installed native library is the version the Expo SDK names", () => {
    const bundled: Record<string, string> = require("expo/bundledNativeModules.json");
    const packages: Record<string, { version?: string }> =
        require("../package-lock.json").packages;
    const wrong = Object.entries(packages).flatMap(([path, { version = "" }]) => {
        const name = path.split("node_modules/").pop() ?? "";
        const named = path ? bundled[name] : undefined;
        if (!named) return [];
        // "~1.2.3" allows later patches, "^1.2.3" later minor versions, otherwise exact.
        const parts = named.startsWith("~") ? 2 : named.startsWith("^") ? 1 : 3;
        const head = (v: string) => v.replace(/^[~^]/, "").split(".").slice(0, parts).join(".");
        return head(version) === head(named) ? [] : [`${name} ${version}, not ${named}`];
    });
    expect(wrong).toEqual([]);
});

// Otherwise Dependabot proposes a version that the test above refuses.
test("Dependabot proposes no library whose version the Expo SDK names", () => {
    const bundled: Record<string, string> = require("expo/bundledNativeModules.json");
    const { dependencies, devDependencies } = require("../package.json");
    // A rule with `update-types` holds back some updates only.
    const ignored = [
        ...readFileSync(".github/dependabot.yml", "utf8").matchAll(
            /- dependency-name: "([^"]+)"(?!\s+update-types)/g
        ),
    ].map(([, name = ""]) => new RegExp(`^${name.split("*").join(".*")}$`));
    const proposed = Object.keys({ ...dependencies, ...devDependencies }).filter(
        (name) => bundled[name] && !ignored.some((rule) => rule.test(name))
    );
    expect(proposed).toEqual([]);
});

// `WebCacheOff.swift` calls these by name, and a call that finds nothing says nothing.
test("Expo's fetch still takes settings without a web cache", () => {
    const [ours, hook, fetch] = [
        "modules/genos-transfer/ios/WebCacheOff.swift",
        "node_modules/expo/ios/Expo/Fetch/ExpoFetchCustomExtension.swift",
        "node_modules/expo/ios/Expo/Fetch/ExpoFetchModule.swift",
    ].map((file) => readFileSync(file, "utf8"));
    expect(ours).toContain('NSClassFromString("EXFetchCustomExtension")');
    expect(hook).toContain("@objc(EXFetchCustomExtension)");
    expect(ours).toContain('"setCustomURLSessionConfigurationProvider:"');
    expect(hook).toMatch(
        /@objc\s+public static func setCustomURLSessionConfigurationProvider\(_ /
    );
    expect(fetch).toContain("concreteConfig = urlSessionConfigurationProvider()");
    // Longer than the app waits for a silent answer of Genos (`shared/ask.ts`).
    expect(ours).toContain("timeoutIntervalForRequest = 600");
});

test("the app asks the server through that fetch, and not another way", () => {
    // With this switch on, React Native's own is used, which does not take the settings.
    for (const file of ["app.config.ts", ".github/workflows/ci.yml", "package.json"]) {
        expect(readFileSync(file, "utf8")).not.toContain("EXPO_PUBLIC_USE_RN_FETCH");
    }
});

test("each language of the app has every text iOS asks permission with", () => {
    const uses = Object.keys(appConfig.locales?.ja ? (appConfig.locales.ja as any).ios : {});
    expect(uses.length).toBeGreaterThan(0);
    for (const locale of ["es", "fr", "zh-Hans", "hi", "ar"]) {
        expect([locale, Object.keys((appConfig.locales?.[locale] as any).ios)]).toEqual([
            locale,
            uses,
        ]);
    }
});
