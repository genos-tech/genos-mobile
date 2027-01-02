/**
 * The device's copy of a note, to read while the editor of the web app loads and when it cannot.
 * It stands where the editor will put the same text, in the editor's sizes, and nothing of it can
 * be changed.
 */
import { useMemo, useState } from "react";
import {
    ActivityIndicator,
    ScrollView,
    type TextStyle,
    useWindowDimensions,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { MessageBody, type Reading } from "@/features/chat/message-body";
import type { CopyCover } from "@/features/web/kept-web-part";
import { useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { readBody } from "@shared/body";
import type { NoteCopy } from "@shared/kept-notes";

/** As the note editor of the web app draws on a phone: its text, then its six headings. */
const readingSizes = (leading: number): Reading => {
    const size = (fontSize: number, more?: TextStyle): TextStyle => ({
        fontSize,
        lineHeight: Math.round(fontSize * leading),
        ...more,
    });
    return {
        text: size(16),
        headings: [24, 21, 18, 16, 14, 13].map((each) => size(each, { fontWeight: "700" })),
    };
};
/** The editor's lines. */
const READING = readingSizes(1.5);
/**
 * Closer at a large text size, where the editor's lines would leave a few words on a screen. The
 * editor does not follow that size, so there is nothing to line up with.
 */
const LARGE_READING = readingSizes(1.25);
/** Where the editor's title and first block stand. */
const SIDE = 22;
const TITLE_TOP = 8;
const TITLE_HEIGHT = 44;
/** The note's name: one step above its largest heading, as in the editor. */
const NAME: TextStyle = { fontSize: 26, lineHeight: 32, fontWeight: "700" };

export function NoteCopyView({ copy, editor, onShow, onRetry }: { copy: NoteCopy } & CopyCover) {
    const t = useMessages();
    const { fontScale } = useWindowDimensions();
    const [floating, setFloating] = useState(0);
    // Drawn once: what the web view says meanwhile does not parse a long note again.
    const sizes = fontScale > 1.3 ? LARGE_READING : READING;
    const body = useMemo(
        () => <MessageBody blocks={readBody(copy.body, t.chats.row.refs)} reading={sizes} />,
        [copy, t, sizes]
    );
    return (
        <View style={{ flex: 1 }}>
            <ScrollView
                contentContainerStyle={{
                    paddingHorizontal: SIDE,
                    paddingTop: TITLE_TOP,
                    // Room for what floats over the end.
                    paddingBottom: Math.max(96, floating + spacing.sm),
                }}
            >
                <View
                    style={{
                        minHeight: TITLE_HEIGHT,
                        justifyContent: "center",
                        marginBottom: 4,
                        // A long title ends before the sign that the editor is opening.
                        paddingEnd: spacing.lg,
                    }}
                >
                    <ThemedText
                        variant="title3"
                        accessibilityRole="header"
                        numberOfLines={3}
                        style={[NAME, { writingDirection: "auto" }]}
                    >
                        {copy.title || t.notes.untitled}
                    </ThemedText>
                </View>
                {body}
            </ScrollView>
            {editor === "opening" ? (
                <View
                    // Where the editor puts its own buttons.
                    style={{ position: "absolute", top: TITLE_TOP + 12, right: spacing.md }}
                    pointerEvents="none"
                >
                    <ActivityIndicator
                        accessibilityLabel={t.notes.copy.opening}
                        color={colors.textSecondary}
                    />
                </View>
            ) : (
                <SafeAreaView
                    edges={["bottom"]}
                    pointerEvents="box-none"
                    onLayout={({ nativeEvent }) => setFloating(nativeEvent.layout.height)}
                    style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 0,
                        alignItems: "center",
                        gap: spacing.sm,
                        padding: spacing.md,
                        // As large as this, the words of the note between them could not be told
                        // from theirs.
                        // So does the line that says why there is no editor: it has no ground of its own.
                        ...((fontScale > 1.3 || editor !== "drawn") && {
                            backgroundColor: colors.background,
                        }),
                    }}
                >
                    {editor === "drawn" ? (
                        <Button title={t.notes.copy.edit} variant="primary" onPress={onShow} />
                    ) : (
                        <Pill
                            icon={editor === "offline" ? "wifi.slash" : "exclamationmark.triangle"}
                            text={
                                editor === "offline" ? t.notes.copy.offline : t.notes.copy.failed
                            }
                        />
                    )}
                    {editor === "failed" ? (
                        <Button title={t.error.retry} onPress={onRetry} />
                    ) : null}
                </SafeAreaView>
            )}
        </View>
    );
}
