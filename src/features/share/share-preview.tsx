import { Image, useWindowDimensions, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import type { SharedIn } from "@/platform/shared-in";
import { colors, radius, spacing } from "@/theme";
import { format } from "@shared/format";

import { aboutOf } from "./share";

const TILE = 56;
/** So many pictures are drawn. How many there are is said beside them. */
const MOST_TILES = 3;
const LINES = 3;
/** Of a line of the title at the usual text size. */
const LINE_HEIGHT = 22;

/** What is being shared, so that one sees it is the right thing. */
export function SharePreview({ shared }: { shared: SharedIn }) {
    const words = useMessages().share;
    const { fontScale } = useWindowDimensions();
    const { title, host } = aboutOf(shared);
    const { files, link } = shared;
    const pictures = files.filter(({ mime }) => mime.startsWith("image/"));
    const count = files.length;
    const said = count === pictures.length ? words.pictures : words.files;
    // Of one file its name says it all.
    const under =
        host || (count > 1 || (count && title !== files[0]!.name) ? format(said, { count }) : "");
    return (
        <View
            accessible
            accessibilityLabel={[title, under].filter(Boolean).join(". ")}
            style={{
                margin: spacing.md,
                marginBottom: spacing.sm,
                padding: spacing.md,
                gap: spacing.sm,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            {pictures.length ? (
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                    {pictures.slice(0, MOST_TILES).map(({ uri }) => (
                        <Image
                            key={uri}
                            source={{ uri }}
                            style={{
                                width: TILE,
                                height: TILE,
                                borderRadius: radius.card,
                                backgroundColor: colors.fill2,
                            }}
                        />
                    ))}
                </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
                {pictures.length || !(count || link) ? null : (
                    // Centered on the first line, at every text size.
                    <View style={{ height: LINE_HEIGHT * fontScale, justifyContent: "center" }}>
                        <LineSymbol
                            name={count ? "doc" : "link"}
                            tintColor={colors.textSecondary}
                            size={18}
                        />
                    </View>
                )}
                {/* The address or the count starts where the title does. */}
                <View style={{ flex: 1, gap: spacing.sm }}>
                    {title ? <ThemedText numberOfLines={LINES}>{title}</ThemedText> : null}
                    {under ? (
                        <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                            {under}
                        </ThemedText>
                    ) : null}
                </View>
            </View>
        </View>
    );
}
