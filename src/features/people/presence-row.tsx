/**
 * Whether the others see oneself as online, and the choice to appear offline, as in the web app.
 * Without a connection there is no row: nothing could be said truly, nor changed.
 */
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, View } from "react-native";

import { Menu } from "@/components/menu";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useIsOffline } from "@/features/chats/use-chats";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, spacing, useIconScale, useLargeText } from "@/theme";

import { Problem } from "./problem";
import { useMyProfile, useSaving } from "./use-my-profile";

/** As wide as the symbols of the rows around it. */
const ICON = 22;
const GAP = 12;
const DOT = 11;

/** Whether the row is drawn: the rows around it round their corners by this. */
export function useShowsPresence(): boolean {
    const offline = useIsOffline();
    const { person, profile } = useMyProfile();
    // A guest is not in the team's list, so what they chose is not known.
    return !!person && !!profile && !offline;
}

export function PresenceRow({ place, onSheet }: { place: Place; onSheet?: boolean }) {
    const t = useMessages();
    const words = t.person.presence;
    const scale = useIconScale();
    const large = useLargeText();
    const shows = useShowsPresence();
    const { person, profile } = useMyProfile();
    const { busy, problem, clear, run } = useSaving(t.status);
    if (!shows || !person || !profile) return null;

    const hidden = !!person.offlineForced;
    const value = hidden ? words.offline : t.chats.row.online;
    const choose = (offlineForced: boolean) => {
        if (offlineForced === hidden) return;
        clear();
        void run(
            () => profile.save({ offlineForced }),
            () => {
                haptics.success();
                announce(offlineForced ? words.alwaysOffline : t.chats.row.online);
            }
        );
    };
    return (
        <View>
            <Menu
                label={words.name}
                value={value}
                disabled={busy}
                testPress="presence"
                items={[
                    {
                        title: t.chats.row.online,
                        icon: "circle.fill",
                        color: colors.online,
                        chosen: !hidden,
                        run: () => choose(false),
                    },
                    {
                        title: words.alwaysOffline,
                        icon: "circle",
                        chosen: hidden,
                        run: () => choose(true),
                    },
                ]}
            >
                {(held) => (
                    <CardRow
                        {...place}
                        onSheet={onSheet}
                        held={held}
                        indent={ICON * scale + GAP}
                        busy={busy}
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: GAP,
                            minHeight: 52,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <View style={{ width: ICON * scale, alignItems: "center" }}>
                            <View
                                style={{
                                    width: DOT * scale,
                                    height: DOT * scale,
                                    borderRadius: DOT * scale,
                                    backgroundColor: hidden ? colors.textTertiary : colors.online,
                                }}
                            />
                        </View>
                        <View
                            style={{
                                flex: 1,
                                flexDirection: large ? "column" : "row",
                                alignItems: large ? "flex-start" : "center",
                                justifyContent: "space-between",
                                columnGap: spacing.md,
                            }}
                        >
                            <ThemedText style={{ flexShrink: 1 }}>{words.name}</ThemedText>
                            <ThemedText style={{ flexShrink: 1, color: colors.textSecondary }}>
                                {value}
                            </ThemedText>
                        </View>
                        {busy ? (
                            <ActivityIndicator color={colors.textSecondary} />
                        ) : (
                            <SymbolView
                                name="chevron.up.chevron.down"
                                size={13 * scale}
                                tintColor={colors.textTertiary}
                            />
                        )}
                    </CardRow>
                )}
            </Menu>
            <Problem text={problem} />
        </View>
    );
}
