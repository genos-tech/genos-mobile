/** The system's bars, as far as a test can see and press them. */
import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

interface Item {
    accessibilityLabel?: string;
    children?: ReactNode;
    isOn?: boolean;
    onPress?: () => void;
}

/** What the bar of the shown screen says. */
export const title = { now: "" };

export function bars() {
    const Toolbar = ({ children }: { children?: ReactNode }) => <View>{children}</View>;
    return {
        Screen: ({ options }: { options: { title: string } }) => {
            title.now = options.title;
            return null;
        },
        SearchBar: (props: { placeholder: string; onChangeText: (event: object) => void }) => (
            <TextInput
                accessibilityLabel={props.placeholder}
                onChangeText={(text) => props.onChangeText({ nativeEvent: { text } })}
            />
        ),
        Toolbar: Object.assign(Toolbar, {
            Badge: () => null,
            Spacer: () => null,
            View: ({ children }: Item) => <>{children}</>,
            Button: ({ accessibilityLabel, onPress }: Item) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={accessibilityLabel}
                    onPress={onPress}
                />
            ),
            Menu: ({ accessibilityLabel, children }: Item) => (
                <>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={accessibilityLabel}
                    />
                    {children}
                </>
            ),
            MenuAction: ({ children, isOn, onPress }: Item) => (
                <Pressable
                    accessibilityRole="menuitem"
                    accessibilityLabel={String(children)}
                    accessibilityState={{ selected: isOn }}
                    onPress={onPress}
                >
                    <Text>{children}</Text>
                </Pressable>
            ),
        }),
    };
}
