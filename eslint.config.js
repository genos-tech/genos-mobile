const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
const prettier = require("eslint-config-prettier/flat");

const HEX_COLOR = {
    selector: "Literal[value=/^#([0-9a-fA-F]{3,4}){1,2}$/]",
    message: "Colors live in src/theme.",
};
// Right-to-left languages need the logical names (Start and End).
const PHYSICAL_SIDES = {
    selector:
        "Property[key.name=/^(margin|padding|border)(Left|Right)|^border(Top|Bottom)(Left|Right)Radius$/]",
    message: "Use the Start and End names, so right-to-left layouts work.",
};

module.exports = defineConfig([
    { ignores: ["node_modules/", "ios/", "android/", "dist/", ".expo/"] },
    expo,
    prettier,
    {
        files: ["src/**/*.{ts,tsx}"],
        rules: {
            "no-console": "error",
            "no-restricted-syntax": ["error", HEX_COLOR, PHYSICAL_SIDES],
        },
    },
    {
        files: ["src/theme/**"],
        rules: { "no-restricted-syntax": ["error", PHYSICAL_SIDES] },
    },
    { files: ["src/platform/log.ts"], rules: { "no-console": "off" } },
    {
        files: ["src/**/*.{ts,tsx}"],
        ignores: ["src/platform/http.ts"],
        rules: {
            "no-restricted-globals": [
                "error",
                { name: "fetch", message: "Use `api` of the session, or `send` of http.ts." },
            ],
        },
    },
    {
        files: ["shared/**/*.ts"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            regex: "^(?!\\./)",
                            message: "shared/ imports only from its own folder.",
                        },
                    ],
                },
            ],
            "no-restricted-globals": [
                "error",
                "window",
                "document",
                "navigator",
                "localStorage",
                "fetch",
                "process",
                "__DEV__",
            ],
        },
    },
]);
