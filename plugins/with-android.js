const fs = require("node:fs");
const path = require("node:path");

const { withDangerousMod, withGradleProperties } = require("expo/config-plugins");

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

/** The app's colors, which Android switches by itself between light and night. */
const withColors = (config, palette) =>
    withDangerousMod(config, [
        "android",
        (built) => {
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

/** What the generated Android project needs and the app config has no field for. */
module.exports = (config, { palette }) =>
    withColors(
        withGradleProperties(config, (built) => {
            const line = built.modResults.find(
                (one) => one.type === "property" && one.key === "org.gradle.jvmargs"
            );
            if (line) line.value = MEMORY;
            else
                built.modResults.push({
                    type: "property",
                    key: "org.gradle.jvmargs",
                    value: MEMORY,
                });
            return built;
        }),
        palette
    );
