import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";

import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, type, useLargeText } from "@/theme";

/** Typing pauses this long before the text is kept on the device. */
const KEEP_MS = 400;
const SEND = 34;

const shape = { borderRadius: MIN_TOUCH / 2, borderCurve: "continuous" } as const;

/** The system's glass where it exists, otherwise a raised surface. */
function Surface({ children }: { children: ReactNode }) {
    return isLiquidGlassAvailable() ? (
        <GlassView isInteractive style={shape}>
            {children}
        </GlassView>
    ) : (
        <View
            style={[
                shape,
                {
                    backgroundColor: colors.raised,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.separator,
                },
            ]}
        >
            {children}
        </View>
    );
}

/** Where a message is written. What is typed is kept, also when the app is closed. */
export function Composer({
    draft,
    onDraft,
    onSend,
}: {
    draft: string;
    onDraft: (text: string) => void;
    /** Rejects when the text could not be kept. */
    onSend: (text: string) => Promise<void>;
}) {
    const t = useMessages();
    const large = useLargeText();
    const { height } = useWindowDimensions();
    const [text, setText] = useState(draft);
    const kept = useRef({ text: draft, onDraft });
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => {
        kept.current.onDraft = onDraft;
    }, [onDraft]);
    useEffect(
        () => () => {
            if (timer.current === undefined) return;
            clearTimeout(timer.current);
            kept.current.onDraft(kept.current.text);
        },
        []
    );
    // The same chat can be open twice; what was typed or sent there counts here too.
    useEffect(() => {
        if (timer.current !== undefined || draft === kept.current.text) return;
        kept.current.text = draft;
        setText(draft);
    }, [draft]);

    const change = (next: string) => {
        setText(next);
        kept.current.text = next;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            timer.current = undefined;
            kept.current.onDraft(next);
        }, KEEP_MS);
    };
    const canSend = text.trim() !== "";
    const send = () => {
        if (!canSend) return;
        onSend(text).catch(() => {
            // Back in the field, with whatever was typed since.
            change([text, kept.current.text].filter(Boolean).join("\n"));
            Alert.alert(t.chat.notKept.title, t.chat.notKept.body);
        });
        change("");
        // At once: an app closed now must not come back with a text that was sent.
        clearTimeout(timer.current);
        timer.current = undefined;
        onDraft("");
    };

    return (
        <Surface>
            <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                <TextInput
                    value={text}
                    onChangeText={change}
                    multiline
                    placeholder={large ? t.chat.writeShort : t.chat.write}
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={t.chat.writeShort}
                    selectionColor={colors.accent}
                    style={[
                        type.body.style,
                        {
                            flex: 1,
                            minHeight: MIN_TOUCH,
                            maxHeight: height * 0.3,
                            paddingTop: 11,
                            paddingBottom: 11,
                            paddingStart: 16,
                            writingDirection: "auto",
                        },
                    ]}
                />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t.chat.send}
                    accessibilityState={{ disabled: !canSend }}
                    disabled={!canSend}
                    onPress={send}
                    style={{
                        width: MIN_TOUCH,
                        height: MIN_TOUCH,
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    {({ pressed }) => (
                        <View
                            style={{
                                width: SEND,
                                height: SEND,
                                borderRadius: SEND / 2,
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor: canSend ? colors.accent : colors.fill2,
                                opacity: pressed ? 0.7 : 1,
                            }}
                        >
                            <SymbolView
                                name="arrow.up"
                                weight="semibold"
                                tintColor={canSend ? colors.onAccent : colors.textTertiary}
                                size={18}
                            />
                        </View>
                    )}
                </Pressable>
            </View>
        </Surface>
    );
}
