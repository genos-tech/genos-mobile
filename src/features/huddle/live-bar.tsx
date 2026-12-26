/** Over the messages of a chat while its huddle runs: who is in it, and the way in. */
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, radius, spacing, useLargeText } from "@/theme";
import { format } from "@shared/format";

import { nameOf, useCall, useLiveHuddle } from "./huddle";
import { goToHuddle } from "./open-huddle";

const FACES = 3;
const FACE = 28;

export function LiveBar({ channelId, userId }: { channelId: string; userId: string }) {
    const t = useMessages().huddle;
    const large = useLargeText();
    const live = useLiveHuddle(channelId);
    const call = useCall();
    // In it already: the mark that goes with every screen leads there.
    if (!live || (call?.channelId === channelId && call.phase !== "moved")) return null;
    const people = live.participants;
    const max = live.maxParticipants;
    // One's own place on another device is not in the way: it is only moved here.
    const others = people.filter((one) => one.userId !== userId).length;
    const isFull = max !== undefined && others >= max;
    return (
        <View
            style={{
                flexDirection: large ? "column" : "row",
                alignItems: large ? "stretch" : "center",
                gap: spacing.sm,
                marginHorizontal: spacing.md,
                marginVertical: spacing.sm,
                paddingVertical: spacing.sm,
                paddingStart: spacing.md,
                paddingEnd: large ? spacing.md : spacing.sm,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.accentSubtle,
            }}
        >
            <View
                accessible
                style={{ flex: large ? undefined : 1, flexDirection: "row", alignItems: "center" }}
            >
                {people.slice(0, FACES).map((person, at) => (
                    <View key={person.id} style={{ marginStart: at ? -FACE / 3 : 0 }}>
                        <Avatar
                            name={nameOf(person.userId) ?? ""}
                            userId={person.userId}
                            size={FACE}
                        />
                    </View>
                ))}
                <ThemedText
                    variant="callout"
                    style={{ flex: 1, marginStart: spacing.sm, fontWeight: "500" }}
                >
                    {isFull
                        ? format(t.full, { count: max })
                        : format(t.live, { count: people.length })}
                </ThemedText>
            </View>
            {isFull ? null : (
                <Button
                    small
                    variant="primary"
                    title={t.join}
                    onPress={() => goToHuddle(channelId, { join: true })}
                />
            )}
        </View>
    );
}
