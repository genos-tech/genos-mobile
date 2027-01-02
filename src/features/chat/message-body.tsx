import type { SymbolViewProps } from "expo-symbols";
import { createContext, type ReactNode, use } from "react";
import { ScrollView, StyleSheet, type TextStyle, useWindowDimensions, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { Media } from "@/features/files/media";
import { openAddress, openLink, openScreen } from "@/features/links/open-address";
import { openTarget } from "@/features/links/open-target";
import {
    colors,
    editorColor,
    highlightColors,
    radius,
    spacing,
    type,
    type TypeVariant,
    wordColors,
} from "@/theme";
import type { Block, Inline } from "@shared/body";
import { openable } from "@shared/safe-link";

/** The sizes of the web app's editor, for a note that the editor takes over from this. */
export interface Reading {
    text: TextStyle;
    /** Level 1 first. */
    headings: TextStyle[];
}
const ReadingSize = createContext<Reading | undefined>(undefined);

/** A link takes the touch from its message, so it passes on a long one. */
const LongPress = createContext<(() => void) | undefined>(undefined);
const Selectable = createContext(false);

const MONO = "Menlo";
/** A note's heading grows with the text size of the phone to about here: body text ends near 50. */
const LARGEST_HEADING = 64;
/** Deeper lists do not move further in: the text would get too narrow. */
const MOST_INDENT = 4;

const TONES: Record<string, { icon: SymbolViewProps["name"]; color: keyof typeof colors }> = {
    warning: { icon: "exclamationmark.triangle", color: "warn" },
    error: { icon: "xmark.octagon", color: "danger" },
    success: { icon: "checkmark.circle", color: "ok" },
    info: { icon: "info.circle", color: "info" },
};

/** What a run of text opens, if it opens anything. */
export function targetOf(run: Inline): (() => void) | null {
    const { link, href, target } = run;
    if (target) return () => openTarget(target);
    // A note opens only in its own team, and a direct chat is in every team of both. A task opens
    // in any.
    if (link?.screen === "note") return () => openLink(link);
    if (link) return () => openScreen(link);
    if (href && openable(href)) return () => openAddress(href);
    return null;
}

function styleOf(run: Inline, opens: boolean, onFill: boolean): TextStyle {
    const line = [
        run.underline || (opens && run.href) ? "underline" : "",
        run.strike ? "line-through" : "",
    ];
    return {
        ...(run.bold && { fontWeight: "700" }),
        ...(run.italic && { fontStyle: "italic" }),
        ...(run.code && { fontFamily: MONO, backgroundColor: colors.fill }),
        ...(editorColor(wordColors, run.textColor) && {
            color: editorColor(wordColors, run.textColor),
        }),
        ...(editorColor(highlightColors, run.backgroundColor) && {
            backgroundColor: editorColor(highlightColors, run.backgroundColor),
        }),
        ...(opens && { color: colors.accentText }),
        ...(run.mention && {
            fontWeight: "600",
            color: colors.accentText,
            // On a filled box the tint would leave too little contrast.
            backgroundColor: onFill ? undefined : colors.accentSubtle,
        }),
        textDecorationLine: (line.filter(Boolean).join(" ") ||
            "none") as TextStyle["textDecorationLine"],
    };
}

function Runs({
    content,
    variant = "body",
    style,
    onFill = false,
    most,
}: {
    content: Inline[];
    variant?: TypeVariant;
    style?: TextStyle;
    onFill?: boolean;
    /** The most the text grows with the phone's text size. */
    most?: number;
}) {
    const onLongPress = use(LongPress);
    const reading = use(ReadingSize);
    const sized = variant === "body" ? [reading?.text, style] : style;
    const selectable = use(Selectable);
    return (
        // The direction follows the text itself, so Arabic starts at the right in any language.
        <ThemedText
            variant={variant}
            selectable={selectable}
            maxFontSizeMultiplier={most}
            style={[{ writingDirection: "auto", flexShrink: 1 }, sized]}
        >
            {content.map((run, index) => {
                const open = targetOf(run);
                if (run.picture) {
                    return (
                        <EmojiGlyph
                            key={index}
                            value={run.text}
                            url={run.picture.url}
                            size={type[variant].style.fontSize}
                        />
                    );
                }
                return (
                    <ThemedText
                        key={index}
                        variant={variant}
                        maxFontSizeMultiplier={most}
                        // Where the text is no part of a row, VoiceOver stops at each of them.
                        accessibilityRole={open ? "link" : undefined}
                        onPress={open ?? undefined}
                        onLongPress={open ? onLongPress : undefined}
                        style={[sized, styleOf(run, !!open, onFill)]}
                    >
                        {run.text}
                    </ThemedText>
                );
            })}
        </ThemedText>
    );
}

function Marked({ mark, children }: { mark: ReactNode; children: ReactNode }) {
    return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm }}>
            {mark}
            <View style={{ flex: 1 }}>{children}</View>
        </View>
    );
}

/** A list's dot or number, as high as the text next to it. */
function Mark({ children, style }: { children: string; style?: TextStyle }) {
    const reading = use(ReadingSize);
    return <ThemedText style={[reading?.text, style]}>{children}</ThemedText>;
}

function TextBlock({ block }: { block: Extract<Block, { kind: "text" }> }) {
    const { role, content } = block;
    const reading = use(ReadingSize);
    switch (role) {
        case "heading": {
            const sized = reading?.headings[(block.level ?? 1) - 1];
            return (
                <Runs
                    content={content}
                    variant={block.level === 1 ? "title3" : "headline"}
                    style={sized}
                    most={sized?.fontSize ? LARGEST_HEADING / sized.fontSize : undefined}
                />
            );
        }
        case "bullet":
            return (
                <Marked mark={<Mark>•</Mark>}>
                    <Runs content={content} />
                </Marked>
            );
        case "number":
            return (
                <Marked
                    mark={
                        <Mark style={{ fontVariant: ["tabular-nums"] }}>{`${block.number}.`}</Mark>
                    }
                >
                    <Runs content={content} />
                </Marked>
            );
        case "check":
            return (
                <Marked
                    mark={
                        // The empty mark is one line of the words high, at every text size.
                        <View style={{ flexDirection: "row", alignItems: "center" }}>
                            <Mark>{"\u200B"}</Mark>
                            <LineSymbol
                                name={block.checked ? "checkmark.square.fill" : "square"}
                                tintColor={
                                    block.checked ? colors.accentText : colors.textSecondary
                                }
                                size={20}
                            />
                        </View>
                    }
                >
                    <Runs content={content} />
                </Marked>
            );
        case "quote":
            return (
                <View
                    style={{
                        borderStartWidth: 3,
                        borderStartColor: colors.fill2,
                        paddingStart: 12,
                    }}
                >
                    <Runs content={content} style={{ color: colors.textSecondary }} />
                </View>
            );
        case "alert": {
            const tone = TONES[block.tone ?? ""] ?? TONES.info!;
            return (
                <View style={box}>
                    <Marked
                        mark={
                            <LineSymbol
                                name={tone.icon}
                                tintColor={colors[tone.color]}
                                size={20}
                            />
                        }
                    >
                        <Runs content={content} onFill />
                    </Marked>
                </View>
            );
        }
        default:
            // An empty line between two paragraphs is one line high.
            return content.length ? <Runs content={content} /> : <ThemedText> </ThemedText>;
    }
}

const box = {
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: colors.fill,
    paddingVertical: 10,
    paddingHorizontal: 12,
} as const;

/** Wide tables move sideways inside their message. */
function Table({ block }: { block: Extract<Block, { kind: "table" }> }) {
    const { fontScale } = useWindowDimensions();
    const columns = Math.max(0, ...block.rows.map((row) => row.length));
    const widths = Array.from({ length: columns }, (_, column) => {
        const longest = Math.max(
            0,
            ...block.rows.map((row) =>
                (row[column] ?? []).reduce((length, run) => length + run.text.length, 0)
            )
        );
        return Math.min(220, Math.max(56, longest * 9 + 24)) * fontScale;
    });
    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View
                style={{
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.separator,
                    borderRadius: radius.card,
                    borderCurve: "continuous",
                    overflow: "hidden",
                }}
            >
                {block.rows.map((row, index) => (
                    <View
                        key={index}
                        style={{
                            flexDirection: "row",
                            borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
                            borderTopColor: colors.separator,
                            backgroundColor: block.header && index === 0 ? colors.fill : undefined,
                        }}
                    >
                        {widths.map((width, column) => (
                            <View key={column} style={{ width, padding: spacing.sm }}>
                                <Runs
                                    content={row[column] ?? []}
                                    variant="secondary"
                                    style={{
                                        color: colors.text,
                                        ...(block.header && index === 0 && { fontWeight: "600" }),
                                    }}
                                />
                            </View>
                        ))}
                    </View>
                ))}
            </View>
        </ScrollView>
    );
}

function Attached({ block }: { block: Extract<Block, { kind: "media" }> }) {
    const onLongPress = use(LongPress);
    return (
        <View style={{ gap: spacing.xs }}>
            <Media block={block} onLongPress={onLongPress} />
            {block.caption ? <ThemedText variant="footnote">{block.caption}</ThemedText> : null}
        </View>
    );
}

function Content({ block }: { block: Block }) {
    switch (block.kind) {
        case "text":
            return <TextBlock block={block} />;
        case "code":
            return (
                <View style={box}>
                    <ThemedText
                        variant="footnote"
                        style={{ fontFamily: MONO, color: colors.text }}
                    >
                        {block.code}
                    </ThemedText>
                </View>
            );
        case "table":
            return <Table block={block} />;
        case "media":
            return <Attached block={block} />;
        case "divider":
            return (
                <View
                    style={{
                        height: StyleSheet.hairlineWidth,
                        marginVertical: spacing.sm,
                        backgroundColor: colors.separator,
                    }}
                />
            );
    }
}

const isListed = (block: Block) =>
    block.kind === "text" && ["bullet", "number", "check"].includes(block.role);

/** The editor's room above and below every block. */
const EDITOR_BLOCK = { paddingVertical: 3 } as const;
const indent = ({ depth }: Block, step: number) => Math.min(depth, MOST_INDENT) * step;

/** Everything a message can hold, from top to bottom. */
export function MessageBody({
    blocks,
    gap = 0,
    selectable = false,
    onLongPress,
    reading,
}: {
    blocks: Block[];
    /** Between paragraphs. A person puts empty lines there; Markdown does not. */
    gap?: number;
    /** Its words can be chosen and copied. */
    selectable?: boolean;
    onLongPress?: () => void;
    /** Left out: the sizes of a message. */
    reading?: Reading;
}) {
    return (
        <ReadingSize value={reading}>
            <LongPress value={onLongPress}>
                <Selectable value={selectable}>
                    {blocks.map((block, index) => (
                        <View
                            key={block.key}
                            style={
                                reading
                                    ? { ...EDITOR_BLOCK, paddingStart: indent(block, 24) }
                                    : {
                                          paddingStart: indent(block, 20),
                                          marginTop:
                                              index && gap
                                                  ? isListed(block) && isListed(blocks[index - 1]!)
                                                      ? gap / 2
                                                      : gap
                                                  : block.kind === "text" && block.role !== "alert"
                                                    ? 0
                                                    : spacing.xs,
                                      }
                            }
                        >
                            <Content block={block} />
                        </View>
                    ))}
                </Selectable>
            </LongPress>
        </ReadingSize>
    );
}
