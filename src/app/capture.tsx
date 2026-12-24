import { Stack, useRouter } from "expo-router";
import { ScrollView, TextInput } from "react-native";

import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import { useSize } from "@/platform/size";
import { colors, spacing, type } from "@/theme";

/** PLACEHOLDER quick capture sheet. */
export default function Capture() {
    const t = useMessages();
    const router = useRouter();
    const size = useSize(() => markScreenOpened("capture"));
    return (
        <>
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.capture.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <ScrollView
                {...size}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ padding: spacing.md }}
            >
                <TextInput
                    multiline
                    autoFocus
                    accessibilityLabel={t.capture.title}
                    placeholder={t.capture.placeholder}
                    placeholderTextColor={colors.textSecondary}
                    style={[type.body.style, { minHeight: 120, textAlignVertical: "top" }]}
                />
            </ScrollView>
        </>
    );
}
