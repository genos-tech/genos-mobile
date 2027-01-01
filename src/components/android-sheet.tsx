/** The list of choices and the field for one line, on Android. Mounted once, over every screen. */
import { useState, useSyncExternalStore } from "react";
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    TextInput,
    useColorScheme,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ask, currentlyAsked, onAsked, type Asked } from "@/platform/android-sheet";
import { colors, MIN_TOUCH, radius, spacing, type } from "@/theme";

import { ThemedText } from "./themed-text";

const close = () => ask(null);

export function AndroidSheet() {
    const dark = useColorScheme() === "dark";
    const asked = useSyncExternalStore(onAsked, currentlyAsked);
    const { bottom } = useSafeAreaInsets();
    // The clock and the battery are drawn over the app, and stay white unless it says otherwise.
    const statusBar =
        Platform.OS === "android" ? (
            <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
        ) : null;
    if (!asked) return statusBar;
    return (
        <Modal transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
            <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={asked.cancel}
                    onPress={close}
                    style={{ flex: 1, backgroundColor: colors.scrim }}
                />
                <View
                    style={{
                        maxHeight: "80%",
                        paddingTop: spacing.sm,
                        paddingBottom: bottom + spacing.sm,
                        backgroundColor: colors.sheetFill,
                        borderTopStartRadius: radius.group,
                        borderTopEndRadius: radius.group,
                    }}
                >
                    {asked.title ? (
                        <ThemedText
                            accessibilityRole="header"
                            variant="footnote"
                            style={{
                                paddingHorizontal: spacing.lg,
                                paddingVertical: spacing.sm,
                                color: colors.textSecondary,
                            }}
                        >
                            {asked.title}
                        </ThemedText>
                    ) : null}
                    {asked.kind === "list" ? <List asked={asked} /> : <Line asked={asked} />}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

function Row({
    title,
    color = colors.text,
    ...props
}: { title: string; color?: typeof colors.text } & React.ComponentProps<typeof Pressable>) {
    return (
        <Pressable
            accessibilityRole="button"
            android_ripple={{ color: colors.fill2 }}
            style={{
                minHeight: MIN_TOUCH,
                justifyContent: "center",
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.sm,
            }}
            {...props}
        >
            <ThemedText style={{ color }}>{title}</ThemedText>
        </Pressable>
    );
}

function List({ asked }: { asked: Extract<Asked, { kind: "list" }> }) {
    return (
        <ScrollView>
            {asked.items.map((item, index) => (
                <Row
                    key={`${index}-${item.title}`}
                    title={item.checked ? `✓  ${item.title}` : item.title}
                    color={
                        item.disabled
                            ? colors.disabledTitle
                            : item.destructive
                              ? colors.danger
                              : colors.text
                    }
                    disabled={item.disabled}
                    accessibilityState={{ selected: item.checked, disabled: item.disabled }}
                    onPress={() => {
                        // Closed first: what runs may ask the next thing.
                        close();
                        item.run();
                    }}
                />
            ))}
            <Row title={asked.cancel} color={colors.textSecondary} onPress={close} />
        </ScrollView>
    );
}

function Line({ asked }: { asked: Extract<Asked, { kind: "line" }> }) {
    const [text, setText] = useState(asked.value);
    const keep = () => {
        close();
        asked.done(text);
    };
    return (
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            <TextInput
                accessibilityLabel={asked.title}
                autoFocus
                value={text}
                onChangeText={setText}
                onSubmitEditing={keep}
                returnKeyType="done"
                selectionColor={colors.accent}
                style={[
                    type.body.style,
                    {
                        minHeight: MIN_TOUCH,
                        paddingHorizontal: spacing.md,
                        borderRadius: radius.card,
                        backgroundColor: colors.fieldFill,
                        color: colors.text,
                    },
                ]}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                <Row title={asked.cancel} color={colors.textSecondary} onPress={close} />
                <Row title={asked.save} color={colors.accentText} onPress={keep} />
            </View>
        </View>
    );
}
