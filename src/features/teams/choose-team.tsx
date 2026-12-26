/** The list of the person's teams, from the Account button that is held down or from Account. */
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Alert, Settings, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { useDataState, useNotSent } from "@/features/data/data";
import { openPick } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { colors } from "@/theme";
import { format } from "@shared/format";
import type { MyTeams } from "@shared/my-teams";

import { changeTeam, type Changed } from "./change-team";
import { markOf, useTeams } from "./use-teams";

/** Changes the team, and says so when it did not work. */
export function useChangeTeam(): (teams: MyTeams, id: string, name: string) => Promise<Changed> {
    const t = useMessages();
    return useCallback(
        async (teams, id, name) => {
            const result = await changeTeam(teams, id);
            if (result === "offline" || result === "gone" || result === "failed") {
                const title = name
                    ? format(t.teams.notOpened, { team: name })
                    : t.teams.otherNotOpened;
                Alert.alert(title, t.teams.why[result], [{ text: t.chat.close }]);
            }
            return result;
        },
        [t]
    );
}

/** Null for a person with one team: there is nothing to choose. */
export function useChooseTeam(): (() => void) | null {
    const t = useMessages();
    const router = useRouter();
    const state = useDataState();
    const { teams, open } = useTeams();
    const real = useNotSent();
    const notSent = Settings.get("genosTestNotSent") ? new Map([["test-team-2", 2]]) : real;
    const change = useChangeTeam();
    if (state.status !== "ready" || !teams || !open || teams.length < 2) return null;
    const mine = state.data.teams;
    return () => {
        // For the next time: whoever joined or left a team since.
        mine.refresh().catch(() => {});
        openPick(router, {
            title: t.teams.change,
            search: t.teams.search,
            options: teams.map((team) => {
                const waits = notSent.get(team.id);
                const about = [
                    team.guest ? t.welcome.guest : null,
                    waits ? format(t.teams.notSent, { count: waits }) : null,
                ].filter((line) => line !== null);
                return {
                    key: team.id,
                    name: [team.name, ...about].join(", "),
                    selected: team.id === open.id,
                    shown: (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                            <Avatar {...markOf(team, teams)} size={36} onSheet />
                            <View style={{ flexShrink: 1 }}>
                                <ThemedText>{team.name}</ThemedText>
                                {about.map((line) => (
                                    <ThemedText
                                        key={line}
                                        variant="secondary"
                                        style={{ color: colors.textSecondary }}
                                    >
                                        {line}
                                    </ThemedText>
                                ))}
                            </View>
                        </View>
                    ),
                };
            }),
            onPick: (id) => {
                const name = teams.find((team) => team.id === id)?.name ?? "";
                // The sheet is told to close first: it is gone with the screens otherwise.
                setTimeout(() => void change(mine, id, name));
            },
        });
    };
}
