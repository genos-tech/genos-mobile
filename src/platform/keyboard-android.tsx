/**
 * `react-native-keyboard-controller` on Android (`metro.config.js`). Its `KeyboardAvoidingView`
 * leaves no room there on a screen of the app: the keyboard came over the field being written in.
 * This one measures where it ends and makes room for what the keyboard covers, which is nothing
 * where the window already became smaller. The rest is the library's.
 */
import { useEffect, useRef, useState } from "react";
import { Keyboard, type HostInstance, View, type ViewProps } from "react-native";

export * from "react-native-keyboard-controller";

// eslint-disable-next-line import/export
export function KeyboardAvoidingView({
    behavior: _behavior,
    automaticOffset: _automaticOffset,
    keyboardVerticalOffset = 0,
    style,
    ...props
}: ViewProps & {
    behavior?: "padding";
    automaticOffset?: boolean;
    keyboardVerticalOffset?: number;
}) {
    const view = useRef<HostInstance>(null);
    const [room, setRoom] = useState(0);
    useEffect(() => {
        const makeRoom = (top: number) =>
            view.current?.measureInWindow((_x, y, _width, height) =>
                setRoom(Math.max(0, y + height - top + keyboardVerticalOffset))
            );
        const shown = Keyboard.addListener("keyboardDidShow", ({ endCoordinates }) =>
            makeRoom(endCoordinates.screenY)
        );
        const hidden = Keyboard.addListener("keyboardDidHide", () => setRoom(0));
        const open = Keyboard.metrics();
        if (open) makeRoom(open.screenY);
        return () => {
            shown.remove();
            hidden.remove();
        };
    }, [keyboardVerticalOffset]);
    return <View ref={view} style={[style, { paddingBottom: room }]} {...props} />;
}
