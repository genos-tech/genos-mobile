const fs = require("node:fs");
const path = require("node:path");

const {
    withAndroidManifest,
    withAndroidStyles,
    withAppBuildGradle,
    withDangerousMod,
    withGradleProperties,
} = require("expo/config-plugins");

// The template's limits end the release build while it shrinks the code ("out of JVM Metaspace").
const MEMORY = "-Xmx4096m -XX:MaxMetaspaceSize=1024m";

/** "#rrggbb" or "rgba(r,g,b,a)" as Android writes it, "#aarrggbb". */
const androidColor = (color) => {
    const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(color.replace(/\s/g, ""));
    if (!rgba) return color;
    const [, r, g, b, a] = rgba;
    const hex = (value) => Math.round(value).toString(16).padStart(2, "0");
    return `#${hex(a * 255)}${hex(r)}${hex(g)}${hex(b)}`;
};

const colorsFile = (colors) =>
    [
        "<resources>",
        ...Object.entries(colors).map(
            ([name, color]) =>
                `    <color name="genos_${name.toLowerCase()}">${androidColor(color)}</color>`
        ),
        "</resources>",
        "",
    ].join("\n");

/** `src/theme/palette.ts`, which imports nothing, so it can be read here. */
const readPalette = (root) => {
    const ts = require("typescript");
    const source = fs.readFileSync(path.join(root, "src/theme/palette.ts"), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS },
    });
    const module = { exports: {} };
    new Function("module", "exports", outputText)(module, module.exports);
    return module.exports.palette;
};

/** The app's colors, which Android switches by itself between light and night. */
const withColors = (config) =>
    withDangerousMod(config, [
        "android",
        (built) => {
            const palette = readPalette(built.modRequest.projectRoot);
            const res = path.join(built.modRequest.platformProjectRoot, "app/src/main/res");
            for (const [folder, colors] of [
                ["values", palette.light],
                ["values-night", palette.dark],
            ]) {
                fs.mkdirSync(path.join(res, folder), { recursive: true });
                fs.writeFileSync(path.join(res, folder, "genos_colors.xml"), colorsFile(colors));
            }
            return built;
        },
    ]);

// Google Play takes a bundle signed with the key of whoever publishes. The key stays outside the
// repository: these say where it is, on the machine that builds. Without them the build is signed
// with the build tools' own key, which the store refuses.
const UPLOAD_KEY = `
android {
    if (System.getenv("GENOS_UPLOAD_KEYSTORE")) {
        signingConfigs {
            upload {
                storeFile file(System.getenv("GENOS_UPLOAD_KEYSTORE"))
                storePassword System.getenv("GENOS_UPLOAD_PASSWORD")
                keyAlias "upload"
                keyPassword System.getenv("GENOS_UPLOAD_PASSWORD")
            }
        }
        buildTypes.release.signingConfig signingConfigs.upload
    }
}
`;

const withUploadKey = (config) =>
    withAppBuildGradle(config, (built) => {
        if (!built.modResults.contents.includes("GENOS_UPLOAD_KEYSTORE")) {
            built.modResults.contents += UPLOAD_KEY;
        }
        return built;
    });

// The calls library brings a service that records the screen. The app shares no screen on Android,
// and Google Play asks for a declaration of every such service.
const UNUSED_SERVICE = "io.livekit.reactnative.webrtc.MediaProjectionService";

const withoutScreenService = (config) =>
    withAndroidManifest(config, (built) => {
        const { manifest } = built.modResults;
        manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
        const app = manifest.application[0];
        app.service = [
            ...(app.service ?? []).filter((one) => one.$["android:name"] !== UNUSED_SERVICE),
            { $: { "android:name": UNUSED_SERVICE, "tools:node": "remove" } },
        ];
        return built;
    });

// The system's own dialogs, such as the date picker, draw with the app's accent.
const withAccent = (config) =>
    withAndroidStyles(config, (built) => {
        const theme = built.modResults.resources.style.find((one) => one.$.name === "AppTheme");
        theme.item = [
            ...theme.item.filter((one) => !one.$.name.endsWith("colorAccent")),
            { $: { name: "android:colorAccent" }, _: "@color/genos_accent" },
            { $: { name: "colorAccent" }, _: "@color/genos_accent" },
        ];
        return built;
    });

/** What the generated Android project needs and the app config has no field for. */
module.exports = (config) => withAccent(withoutScreenService(withAll(config)));

const withAll = (config) =>
    withUploadKey(
        withColors(
            withGradleProperties(config, (built) => {
                const line = built.modResults.find(
                    (one) => one.type === "property" && one.key === "org.gradle.jvmargs"
                );
                if (line) line.value = MEMORY;
                else {
                    built.modResults.push({
                        type: "property",
                        key: "org.gradle.jvmargs",
                        value: MEMORY,
                    });
                }
                return built;
            })
        )
    );
