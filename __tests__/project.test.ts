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

test("a local build uses its own identifier, never the App Store one", () => {
    expect(appConfig.ios?.bundleIdentifier).toBe("dev.genosai.app.dev");
});
