import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { LineSymbol } from "@/components/line-symbol";

import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { Notice } from "@/components/notice";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { openWebsite } from "@/platform/browser";
import { log } from "@/platform/log";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { myTeams, type Team } from "@shared/teams";

import { api, session, useSessionState } from "./session";
import { testTeams } from "./test-session";

/**
 * Between signing in and the app: which account it is after a sign-in in the browser, and which
 * team this phone is for when the server does not know. Nothing is loaded before that.
 */
export function WelcomeScreen() {
    const t = useMessages();
    const state = useSessionState();
    const account = state.status === "signed-in" ? state.account : null;
    const needsTeam = account?.teamId === null;
    const toConfirm = account?.toConfirm === true;
    const [teams, setTeams] = useState<Team[] | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    /** Goes up to ask again. */
    const [attempt, setAttempt] = useState(0);
    const [leaving, setLeaving] = useState(false);

    const open = useCallback(
        async (teamId?: string) => {
            try {
                await session.confirm(teamId);
            } catch (error) {
                log.error("session.team_not_saved", { name: (error as Error).name });
                setProblem(t.signInProblem.device);
            }
        },
        [t]
    );

    useEffect(() => {
        if (!needsTeam) return;
        const asked = api ? myTeams(api) : testTeams();
        if (!asked) return;
        let current = true;
        asked.then(
            (found) => {
                if (!current) return;
                setTeams(found);
                // Nothing to choose, and nothing to look at first.
                if (found.length === 1 && !toConfirm) void open(found[0]!.id);
            },
            (error: unknown) => {
                if (!current) return;
                const offline = error instanceof ApiError && error.kind === "offline";
                setProblem(offline ? t.signInProblem.offline : t.signInProblem.server);
            }
        );
        return () => {
            current = false;
        };
    }, [needsTeam, toConfirm, attempt, open, t]);

    if (!account) return null;

    const again = () => {
        setTeams(null);
        setProblem(null);
        setAttempt((n) => n + 1);
    };
    const only = teams?.length === 1 ? teams[0]! : null;
    const ready = !needsTeam || only !== null;

    return (
        <FormScreen onLayout={() => markScreenOpened("welcome")}>
            <View style={{ gap: spacing.xs }}>
                <ThemedText variant="secondary">{t.welcome.title}</ThemedText>
                <ThemedText variant="title" accessibilityRole="header" selectable>
                    {account.name}
                </ThemedText>
                <ThemedText variant="secondary" selectable>
                    {account.email}
                </ThemedText>
            </View>
            {problem ? (
                <Notice kind="error" text={problem}>
                    <Button variant="link" title={t.error.retry} onPress={again} />
                </Notice>
            ) : null}
            {needsTeam && !teams && !problem ? (
                <ActivityIndicator accessibilityLabel={t.welcome.loading} />
            ) : null}
            {ready ? (
                <Button
                    variant="primary"
                    title={t.welcome.open}
                    onPress={() => void open(only?.id)}
                />
            ) : null}
            {needsTeam && teams?.length === 0 ? (
                <>
                    <ThemedText>{t.welcome.noTeam}</ThemedText>
                    <Button
                        variant="primary"
                        title={t.welcome.openWebsite}
                        accessibilityRole="link"
                        onPress={() => void openWebsite("/signin")}
                    />
                    <Button title={t.welcome.checkAgain} onPress={again} />
                </>
            ) : null}
            {needsTeam && teams && teams.length > 1 ? (
                <TeamList teams={teams} onChoose={(id) => void open(id)} />
            ) : null}
            <Button
                variant="link"
                title={t.welcome.other}
                busy={leaving}
                onPress={() => {
                    setLeaving(true);
                    void session.signOut();
                }}
            />
        </FormScreen>
    );
}

function TeamList({ teams, onChoose }: { teams: Team[]; onChoose: (id: string) => void }) {
    const t = useMessages();
    return (
        <View style={{ gap: spacing.sm }}>
            <ThemedText variant="headline" accessibilityRole="header">
                {t.welcome.chooseTeam}
            </ThemedText>
            <View
                style={{
                    borderRadius: radius.group,
                    borderCurve: "continuous",
                    backgroundColor: colors.fill,
                    overflow: "hidden",
                }}
            >
                {teams.map((team, index) => (
                    <Pressable
                        key={team.id}
                        accessibilityRole="button"
                        accessibilityLabel={
                            team.guest ? `${team.name}, ${t.welcome.guest}` : team.name
                        }
                        onPress={() => onChoose(team.id)}
                        style={({ pressed }) => ({
                            minHeight: MIN_TOUCH,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: spacing.sm,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.sm,
                            borderTopWidth: index ? 1 : 0,
                            borderColor: colors.separator,
                            backgroundColor: pressed ? colors.fill2 : undefined,
                        })}
                    >
                        <ThemedText style={{ flex: 1 }}>{team.name}</ThemedText>
                        {team.guest ? (
                            <ThemedText variant="secondary">{t.welcome.guest}</ThemedText>
                        ) : null}
                        <LineSymbol
                            name="chevron.forward"
                            size={14}
                            tintColor={colors.textTertiary}
                        />
                    </Pressable>
                ))}
            </View>
        </View>
    );
}
