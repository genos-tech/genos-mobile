import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";

import { changingScreenUp, useChangingTeam } from "./change-team";
import { markOf } from "./use-teams";

/** Most teams are open before this. */
const SLOW_MS = 700;

/** Stands alone while another team opens: nothing of the one before is left, and which one comes. */
export function ChangingScreen() {
    const t = useMessages();
    const coming = useChangingTeam();
    // The last thing it shows is the team, also as it goes.
    const [team] = useState(coming);
    const [slow, setSlow] = useState(false);
    useEffect(changingScreenUp, []);
    useEffect(() => {
        const timer = setTimeout(() => setSlow(true), SLOW_MS);
        return () => clearTimeout(timer);
    }, []);
    const words = team ? format(t.teams.opening, { team: team.name }) : "";
    useEffect(() => {
        if (words) announce(words);
    }, [words]);
    if (!team) return null;
    return (
        <View
            accessible
            accessibilityLabel={words}
            onLayout={() => markScreenOpened("changing-team")}
            style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                gap: spacing.md,
                padding: spacing.lg,
                backgroundColor: colors.background,
            }}
        >
            <Avatar {...markOf(team, null)} size={72} />
            <ThemedText variant="title3" style={{ textAlign: "center" }}>
                {team.name}
            </ThemedText>
            {/* Its room is there from the start, so nothing moves. */}
            <ActivityIndicator animating={slow} color={colors.textSecondary} />
        </View>
    );
}
