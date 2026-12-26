import { Image, Text, type TextStyle, useWindowDimensions, View } from "react-native";

import { useFile } from "@/features/files/use-files";
import { colors } from "@/theme";
import { nameOf } from "@shared/emoji";

import { useKeptPicture, useTeamEmoji } from "./use-emoji";

/**
 * A picture of the team. It is fetched once and then shown also without a connection. A built-in
 * one has a small still picture on the device: `still` draws only that, and otherwise it stands
 * there until the picture itself, which may move, has come.
 */
export function EmojiPicture({
    url,
    name,
    side,
    still,
}: {
    url: string;
    name: string;
    side: number;
    still: boolean;
}) {
    const small = useKeptPicture(url);
    const only = still && small !== null;
    const state = useFile(url, `${name}.png`, !only);
    const whole = !only && state.status === "ready" && state.file.picture ? state.file.uri : null;
    const uri = whole ?? small;
    if (uri) {
        return (
            <Image
                source={{ uri }}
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
    still = false,
    style,
}: {
    value: string;
    url?: string;
    /** Of a character, in points; a picture is a little larger, as characters are drawn. */
    size: number;
    /** Whether it grows with the person's text size. */
    scaled?: boolean;
    /** Among many to choose from: the small still picture is enough. */
    still?: boolean;
    style?: TextStyle;
}) {
    const { fontScale } = useWindowDimensions();
    const name = nameOf(value);
    const found = useTeamEmoji(name);
    const source = url ?? found?.url;
    if (name && source) {
        const side = Math.round(size * 1.15 * (scaled ? fontScale : 1));
        return <EmojiPicture url={source} name={name} side={side} still={still} />;
    }
    return (
        <Text allowFontScaling={scaled} style={[{ fontSize: size, color: colors.text }, style]}>
            {value}
        </Text>
    );
}
