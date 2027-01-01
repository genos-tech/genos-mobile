import * as real from "expo-router";

import { ToolbarBar } from "@/components/android-toolbar";

export * from "expo-router";

/**
 * `expo-router` on Android: `metro.config.js` gives this to the screens in its place. The top bar
 * of the library draws Apple's symbols and text buttons on iOS only, and on Android shows neither,
 * so the same elements are drawn by `components/android-toolbar.tsx`.
 */
export const Stack = Object.assign(
    (props: React.ComponentProps<typeof real.Stack>) => <real.Stack {...props} />,
    real.Stack,
    { Toolbar: ToolbarBar }
);
