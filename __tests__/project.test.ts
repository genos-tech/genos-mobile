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
