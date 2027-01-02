/**
 * A line of words from people, which may hold the team's picture emoji as `:name:`. Every list,
 * card and preview draws such words with this, so that a code never stands where the picture
 * belongs. The words themselves stay as they are: copying, search and the server get the code.
 *
 * Only for words a person wrote with emoji in mind: a message, a comment, a question. A name or a
 * title (of a person, an AI app, a task, a note, a file) is plain text and takes `ThemedText`, or
 * `plain` on its run: "plugin:genos:genos" is a name, not a picture.
 */
import { type ComponentProps, useCallback } from "react";
import { StyleSheet, Text, type TextStyle, useWindowDimensions } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { type as textType } from "@/theme";
import { emojiParts, spokenEmoji, type TeamEmoji } from "@shared/emoji";

import { EmojiPicture } from "./glyph";
import { useEmoji } from "./use-emoji";

/** A stretch of the line with its own look, such as a person's name or a found word. */
export interface Run {
    text: string;
    style?: TextStyle;
    /** A name or a title inside the line: no pictures in it. */
    plain?: boolean;
}

type Props = Omit<ComponentProps<typeof ThemedText>, "children"> & { text: string | Run[] };

const urls = new WeakMap<TeamEmoji[], Map<string, string>>();

/** Which names are pictures of this team. */
function useUrlOf(): (name: string) => string | undefined {
    const { team } = useEmoji();
    let names = urls.get(team);
    if (!names) urls.set(team, (names = new Map(team.map((one) => [one.name, one.url]))));
    const found = names;
    return useCallback((name: string) => found.get(name), [found]);
}

/** For labels of a screen reader and other places that take text only. */
export function useSpokenEmoji(): (text: string) => string {
    const urlOf = useUrlOf();
    return useCallback((text: string) => spokenEmoji(text, urlOf), [urlOf]);
}

/** Nested only where a run has a look of its own. */
const styled = (run: Run, key: number, inside = run.text as React.ReactNode) =>
    run.style ? (
        <Text key={key} style={run.style}>
            {inside}
        </Text>
    ) : (
        inside
    );

export function EmojiText({ text, ...props }: Props) {
    const runs = typeof text === "string" ? [{ text }] : text;
    // Almost every line has no colon at all, and then costs what a plain one costs.
    if (runs.some((run) => !run.plain && run.text.includes(":")))
        return <Pictured runs={runs} {...props} />;
    return <ThemedText {...props}>{runs.map((run, index) => styled(run, index))}</ThemedText>;
}

function Pictured({ runs, ...props }: Omit<Props, "text"> & { runs: Run[] }) {
    const urlOf = useUrlOf();
    const { fontScale } = useWindowDimensions();
    const split = runs.map((run) => (run.plain ? [run.text] : emojiParts(run.text, urlOf)));
    const pictured = split.some((parts) => parts.some((part) => typeof part !== "string"));

    const { variant = "body", style, maxFontSizeMultiplier, allowFontScaling } = props;
    const size = StyleSheet.flatten([textType[variant].style as TextStyle, style])?.fontSize ?? 17;
    // A picture does not grow with the words by itself.
    const grown =
        allowFontScaling === false ? 1 : Math.min(fontScale, maxFontSizeMultiplier || fontScale);
    const side = Math.round(size * 1.15 * grown);

    return (
        <ThemedText
            {...(pictured && {
                accessibilityLabel: runs
                    .map((run) => (run.plain ? run.text : spokenEmoji(run.text, urlOf)))
                    .join(""),
            })}
            {...props}
        >
            {runs.map((run, index) =>
                styled(
                    run,
                    index,
                    split[index]!.map((part, at) =>
                        typeof part === "string" ? (
                            part
                        ) : (
                            <EmojiPicture
                                key={`${index}.${at}`}
                                url={part.url}
                                name={part.name}
                                side={side}
                                still
                            />
                        )
                    )
                )
            )}
        </ThemedText>
    );
}
