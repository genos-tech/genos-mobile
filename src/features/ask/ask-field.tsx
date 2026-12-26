import { type ComponentRef, useRef } from "react";
import { TextInput, useWindowDimensions, View } from "react-native";

import { SendButton } from "@/components/send-button";
import { Surface } from "@/features/chat/composer";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, type, useLargeText } from "@/theme";
import type { Ask } from "@shared/ask";

/** Where a question is typed. While Genos answers, the button that sends stops the answer. */
export function AskField({
    ask,
    text,
    running,
    offline,
    first,
    opening,
}: {
    /** Null while what is kept on the device is being opened: nothing typed could be kept. */
    ask: Ask | null;
    text: string;
    running: boolean;
    offline: boolean;
    /** Nothing was asked yet. */
    first: boolean;
    /** An earlier conversation is on its way: the question would not know where to go. */
    opening: boolean;
}) {
    const t = useMessages().ask;
    const large = useLargeText();
    const { height } = useWindowDimensions();
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    const canSend = !!ask && !offline && !opening && text.trim() !== "";
    const on = running || canSend;

    useTestPress("ask-write", ask && (() => field.current?.focus()));

    return (
        <Surface>
            <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                <TextInput
                    ref={field}
                    value={text}
                    onChangeText={ask?.write}
                    editable={!!ask}
                    multiline
                    placeholder={large ? t.writeShort : first ? t.write : t.writeMore}
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={t.writeShort}
                    selectionColor={colors.accent}
                    style={[
                        type.body.style,
                        {
                            flex: 1,
                            minHeight: MIN_TOUCH,
                            maxHeight: height * 0.3,
                            paddingVertical: 11,
                            paddingStart: 16,
                            writingDirection: "auto",
                        },
                    ]}
                />
                <SendButton
                    label={running ? t.stop : t.send}
                    icon={running ? "stop.fill" : "arrow.up"}
                    ready={on}
                    busy={false}
                    onPress={() => (running ? ask?.stop() : ask?.send())}
                />
            </View>
        </Surface>
    );
}
