/**
 * The system's own list of choices, from the bottom of the screen. PLACEHOLDER on Android, which
 * shows three choices at most this way: a longer list needs a sheet of its own there.
 */
import { ActionSheetIOS, Alert, Platform } from "react-native";

export interface Choice {
    title: string;
    run: () => void;
    destructive?: boolean;
}

export function choose(title: string, choices: Choice[], cancel: string): void {
    if (Platform.OS === "ios") {
        const destructive = choices.findIndex((choice) => choice.destructive);
        ActionSheetIOS.showActionSheetWithOptions(
            {
                title,
                options: [...choices.map((choice) => choice.title), cancel],
                cancelButtonIndex: choices.length,
                ...(destructive >= 0 && { destructiveButtonIndex: destructive }),
            },
            (index) => choices[index]?.run()
        );
        return;
    }
    Alert.alert(
        title,
        undefined,
        choices.map((choice) => ({
            text: choice.title,
            onPress: choice.run,
            style: choice.destructive ? "destructive" : "default",
        })),
        { cancelable: true }
    );
}
