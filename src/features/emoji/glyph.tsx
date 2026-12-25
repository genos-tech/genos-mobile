import { Image, Text, type TextStyle, useWindowDimensions, View } from "react-native";

import { useFile } from "@/features/files/use-files";
import { colors } from "@/theme";
import { nameOf } from "@shared/emoji";

import { useTeamEmoji } from "./use-emoji";

/** A picture of the team. It is fetched once and then shown also without a connection. */
function Picture({ url, name, side }: { url: string; name: string; side: number }) {
    const state = useFile(url, `${name}.png`, true);
    if (state.status === "ready" && state.file.picture) {
        return (
            <Image
                source={{ uri: state.file.uri }}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
                style={{ width: side, height: side }}
            />
        );
    }
    // What cannot be drawn keeps its name, as on the web.
    if (state.status === "failed" || state.status === "ready") {
        return <Text style={{ color: colors.textSecondary }}>{`:${name}:`}</Text>;
    }
    return (
        <View
            style={{ width: side, height: side, borderRadius: 4, backgroundColor: colors.fill2 }}
        />
    );
}

/**
 * One emoji: a character as text, or the team's picture for `:name:`. It takes the place of text,
 * so it can stand inside a line. `url` is the picture a message itself names.
 */
export function EmojiGlyph({
    value,
    url,
    size,
    scaled = true,
    style,
}: {
    value: string;
    url?: string;
    /** Of a character, in points; a picture is a little larger, as characters are drawn. */
    size: number;
    /** Whether it grows with the person's text size. */
    scaled?: boolean;
    style?: TextStyle;
}) {
    const { fontScale } = useWindowDimensions();
    const name = nameOf(value);
    const found = useTeamEmoji(name);
    const source = url ?? found?.url;
    if (name && source) {
        const side = Math.round(size * 1.15 * (scaled ? fontScale : 1));
        return <Picture url={source} name={name} side={side} />;
    }
    return (
        <Text allowFontScaling={scaled} style={[{ fontSize: size, color: colors.text }, style]}>
            {value}
        </Text>
    );
}
