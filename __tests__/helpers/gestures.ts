/**
 * Stands in for the gesture library in every test: its own part of the app draws, and `swipe` in
 * `swipes.ts` moves the finger. Set up in package.json.
 */
jest.mock("react-native-gesture-handler", () => {
    const { cloneElement } = jest.requireActual<typeof import("react")>("react");
    const { View } = jest.requireActual<typeof import("react-native")>("react-native");
    return {
        GestureHandlerRootView: View,
        usePanGesture: (config: unknown) => config,
        GestureDetector: ({
            gesture,
            children,
        }: {
            gesture: unknown;
            children: React.ReactElement<object>;
        }) => cloneElement(children, { testID: "swipe", gesture } as object),
    };
});
