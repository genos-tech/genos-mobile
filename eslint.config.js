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

// A list or screen that leaves the bars' room to the system must not stretch its content as well:
// it could then be scrolled into empty space and stay there (see EmptyPlace in message-view).
const STRETCHED_CONTENT = {
    selector:
        "JSXOpeningElement:has(> JSXAttribute[name.name='contentInsetAdjustmentBehavior']) > JSXAttribute[name.name='contentContainerStyle'] Property[key.name='flexGrow']",
    message: "Do not stretch this content: use EmptyPlace for what an empty screen says.",
};
// The system's own keyboard room scrolls the list to where the top bar covers its beginning.
const KEYBOARD_INSETS = {
    selector: "JSXAttribute[name.name='automaticallyAdjustKeyboardInsets']",
    message: "Use KeyboardAwareScrollView, or let a drag put the keyboard away.",
};

module.exports = defineConfig([
    { ignores: ["node_modules/", "ios/", "android/", "dist/", ".expo/"] },
    expo,
    prettier,
    {
        files: ["src/**/*.{ts,tsx}"],
        rules: {
            "no-console": "error",
            "no-restricted-syntax": [
                "error",
                HEX_COLOR,
                PHYSICAL_SIDES,
                STRETCHED_CONTENT,
                KEYBOARD_INSETS,
            ],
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
