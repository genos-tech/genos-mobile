/**
 * The formatting of the message field: one row of buttons under the words, the most used first.
 * It moves sideways. Colors are for marked words: their sign shows then, and opens them above.
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import {
    colors,
    type EditorColor,
    editorColor,
    editorColors,
    highlightColors,
    MIN_TOUCH,
    radius,
    spacing,
    wordColors,
} from "@/theme";

import { type Format, type Formats, type Sign } from "./rich-field";

const BUTTONS: [Format, SymbolViewProps["name"]][] = [
    ["bold", "bold"],
    ["italic", "italic"],
    ["bullet", "list.bullet"],
    ["number", "list.number"],
    ["quote", "text.quote"],
    ["code", "chevron.left.forwardslash.chevron.right"],
    ["codeBlock", "curlybraces"],
    ["strike", "strikethrough"],
    ["underline", "underline"],
    ["check", "checklist"],
];

function Button({
    label,
    symbol,
    on,
    off,
    onPress,
}: {
    label: string;
    symbol: SymbolViewProps["name"];
    on?: boolean;
    off?: boolean;
    onPress: () => void;
}) {
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: !!on, disabled: !!off }}
            disabled={off}
            onPress={onPress}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
                opacity: off ? 0.35 : 1,
            }}
        >
            <View
                style={{
                    width: 34,
                    height: 34,
                    borderRadius: radius.card,
                    borderCurve: "continuous",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: on ? colors.accentSubtle : undefined,
                }}
            >
                <SymbolView
                    name={symbol}
                    weight={on ? "semibold" : "regular"}
                    tintColor={on ? colors.accentText : colors.textSecondary}
                    size={19}
                />
            </View>
        </Press>
    );
}

/** One row of colors under what it colors: none first, then the web editor's nine. */
function Swatches({
    title,
    none,
    chosen,
    ground,
    onPick,
}: {
    title: string;
    none: string;
    chosen: EditorColor | undefined;
    /** The colors of the ground behind the words, rather than of the words. */
    ground: boolean;
    onPick: (name: EditorColor | null) => void;
}) {
    const t = useMessages();
    useColorScheme();
    return (
        <View>
            <ThemedText
                variant="footnote"
                // The row below says it to VoiceOver.
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={{ paddingStart: spacing.md, paddingTop: spacing.sm }}
            >
                {title}
            </ThemedText>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="always"
                accessibilityLabel={title}
                contentContainerStyle={{ paddingHorizontal: spacing.xs }}
            >
                {([null, ...editorColors] as const).map((name) => {
                    const on = name === (chosen ?? null);
                    return (
                        <Press
                            key={name ?? "none"}
                            accessibilityRole="button"
                            accessibilityLabel={`${title}: ${name ? t.format.colors[name] : none}`}
                            accessibilityState={{ selected: on }}
                            onPress={() => onPick(name)}
                            style={{
                                width: MIN_TOUCH,
                                height: MIN_TOUCH,
                                alignItems: "center",
                                justifyContent: "center",
                            }}
                        >
                            <View
                                style={{
                                    width: 30,
                                    height: 30,
                                    borderRadius: 15,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    borderWidth: on ? 2 : StyleSheet.hairlineWidth,
                                    borderColor: on ? colors.accentText : colors.separator,
                                    backgroundColor: ground
                                        ? editorColor(highlightColors, name ?? undefined)
                                        : undefined,
                                }}
                            >
                                {/* A mark, not text to read: it keeps its size. */}
                                <Text
                                    allowFontScaling={false}
                                    style={{
                                        fontSize: 16,
                                        fontWeight: "700",
                                        color:
                                            (!ground &&
                                                editorColor(wordColors, name ?? undefined)) ||
                                            colors.text,
                                    }}
                                >
                                    A
                                </Text>
                            </View>
                        </Press>
                    );
                })}
            </ScrollView>
        </View>
    );
}

export function FormatBar({
    formats,
    selected,
    choosing,
    onToggle,
    onColor,
    onChoosing,
    onBegin,
}: {
    formats: Formats;
    /** Words are marked: they can be given a color. */
    selected: boolean;
    /** The colors are open. */
    choosing: boolean;
    onToggle: (format: Format) => void;
    onColor: (of: "words" | "ground", name: EditorColor | null) => void;
    onChoosing: (open: boolean) => void;
    /** "@" or "#" was pressed. */
    onBegin: (sign: Sign) => void;
}) {
    const t = useMessages();
    return (
        <View>
            {choosing && selected ? (
                <View>
                    <Swatches
                        title={t.format.textColor}
                        none={t.format.noColor}
                        chosen={formats.words}
                        ground={false}
                        onPick={(name) => onColor("words", name)}
                    />
                    <Swatches
                        title={t.format.highlight}
                        none={t.format.noColor}
                        chosen={formats.ground}
                        ground
                        onPick={(name) => onColor("ground", name)}
                    />
                </View>
            ) : null}
            <ScrollView
                testID="format-bar"
                horizontal
                showsHorizontalScrollIndicator={false}
                // The keyboard stays, and one tap is enough.
                keyboardShouldPersistTaps="always"
                contentContainerStyle={{ paddingHorizontal: spacing.xs }}
            >
                <Button label={t.format.mention} symbol="at" onPress={() => onBegin("@")} />
                <Button label={t.format.reference} symbol="number" onPress={() => onBegin("#")} />
                {BUTTONS.map(([format, symbol]) => (
                    <Button
                        key={format}
                        label={t.format[format]}
                        symbol={symbol}
                        on={formats.on.has(format)}
                        off={formats.off.has(format)}
                        onPress={() => onToggle(format)}
                    />
                ))}
                {selected ? (
                    <Button
                        label={t.format.color}
                        symbol="paintpalette"
                        on={choosing || !!formats.words || !!formats.ground}
                        onPress={() => onChoosing(!choosing)}
                    />
                ) : null}
            </ScrollView>
        </View>
    );
}
