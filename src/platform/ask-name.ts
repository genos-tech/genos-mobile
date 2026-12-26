/**
 * The system's own question for one line of text. PLACEHOLDER on Android, which has none: it needs
 * a sheet of its own there, with the Android app.
 */
import { Alert, Platform } from "react-native";

export function askName({
    title,
    value = "",
    save,
    cancel,
    done,
}: {
    title: string;
    value?: string;
    /** The words of the button that keeps it. */
    save: string;
    cancel: string;
    done: (name: string) => void;
}) {
    if (Platform.OS !== "ios") return;
    Alert.prompt(
        title,
        undefined,
        [
            { text: cancel, style: "cancel" },
            {
                text: save,
                onPress: (typed?: string) => {
                    const name = typed?.trim().slice(0, 255);
                    if (name && name !== value) done(name);
                },
            },
        ],
        "plain-text",
        value
    );
}
