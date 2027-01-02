import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { LineSymbol } from "@/components/line-symbol";
import { Notice } from "@/components/notice";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { startOwnTeam } from "@/features/teams/own-team";
import { markOf } from "@/features/teams/use-teams";
import { waitingInvitation } from "@/features/teams/invitation";
import { useJoinRequests, useLookAgain, useTeamDoor } from "@/features/teams/use-team-door";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import type { NoWorkspace } from "@shared/team-door";
import { myTeams, type Team } from "@shared/teams";

import { workspaceName } from "./apple-account";
import { FirstPage } from "./first-page";
import { api, session, useSessionState } from "./session";
import { testTeams } from "./test-session";

const doNothing = () => {};
/** The picture of a team, as in the list to switch teams. */
const MARK = 36;

/**
 * Between signing in and the app: which account it is after a sign-in in the browser, and which
 * team this phone is for when the server does not know. A new person gets a workspace of their own
 * here, and who has a reason to choose gets the first page (`first-page.tsx`). Nothing is loaded
 * before that.
 */
export function WelcomeScreen() {
    const t = useMessages();
    const state = useSessionState();
    const account = state.status === "signed-in" ? state.account : null;
    const userId = account?.userId;
    const needsTeam = account?.teamId === null;
    const toConfirm = account?.toConfirm === true;
    /** The person said that it is this account. A workspace must not be made for a wrong one. */
    const [agreed, setAgreed] = useState(false);
    const known = !toConfirm || agreed;
    const [teams, setTeams] = useState<Team[] | null>(null);
    const [starting, setStarting] = useState(false);
    /** Why the person has to choose. "link": of an invitation that they tapped. */
    const [reason, setReason] = useState<NoWorkspace | "failed" | "link" | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    /** Goes up to ask again. */
    const [attempt, setAttempt] = useState(0);
    const [leaving, setLeaving] = useState(false);
    const door = useTeamDoor(needsTeam ? account : null);
    const requests = useJoinRequests(reason ? door : null);

    const open = useCallback(
        async (teamId?: string) => {
            const { state: now } = session;
            // Someone else signed in while this was on its way.
            if (now.status !== "signed-in" || now.account.userId !== userId) return;
            try {
                await session.confirm(teamId);
            } catch (error) {
                log.error("session.team_not_saved", { name: (error as Error).name });
                setProblem(t.signInProblem.device);
            }
        },
        [t, userId]
    );

    const name = workspaceName(account?.name ?? "", t.appleAccount.workspace);
    useEffect(() => {
        if (!needsTeam) return;
        const asked = api ? myTeams(api) : testTeams();
        if (!asked) return;
        let current = true;
        const failed = (error: unknown) => {
            if (!current) return;
            const offline = error instanceof ApiError && error.kind === "offline";
            setProblem(offline ? t.signInProblem.offline : t.signInProblem.server);
        };
        asked
            .then(async (found) => {
                if (!current) return;
                setTeams(found);
                // Nothing to choose, and nothing to look at first.
                if (found.length === 1 && known) return open(found[0]!.id);
                if (found.length || !known || !door) return;
                // They came for that team, not for a workspace of their own.
                if (waitingInvitation()) return setReason("link");
                setStarting(true);
                try {
                    const started = await door.start(name);
                    // Also when this screen was drawn again meanwhile: the team is there now.
                    if (started.kind === "created") await open(started.teamId);
                    else if (current) setReason(started.reason);
                } catch (error) {
                    log.error("session.no_workspace", { name: (error as Error).name });
                    if (!current) return;
                    if (error instanceof ApiError && error.kind === "offline") failed(error);
                    else setReason("failed");
                } finally {
                    if (current) setStarting(false);
                }
            })
            .catch(failed);
        return () => {
            current = false;
        };
    }, [needsTeam, known, attempt, open, door, name, t]);

    /** Whether an owner agreed, or an invitation was taken in the browser. */
    const { look } = requests;
    const lookAgain = useCallback(() => {
        look();
        const asked = api ? myTeams(api) : null;
        asked?.then(
            (found) => {
                if (!found.length) return;
                setTeams(found);
                if (found.length === 1) void open(found[0]!.id);
            },
            () => {}
        );
    }, [look, open]);
    const waits =
        reason === "join_request" || requests.all.some(({ state: what }) => what === "waiting");
    const chooses = reason !== null && teams?.length === 0;
    useLookAgain(chooses ? lookAgain : doNothing, chooses && waits);

    if (!account) return null;

    const again = () => {
        setTeams(null);
        setProblem(null);
        setAttempt((n) => n + 1);
    };
    const only = teams?.length === 1 ? teams[0]! : null;
    const ready = !needsTeam || only !== null || (teams?.length === 0 && !known);
    const leave = () => {
        setLeaving(true);
        void session.signOut();
    };
    /** "Start on my own": the team the server makes by itself, and where it makes none, ours. */
    const startOwn = () =>
        startOwnTeam(door!, name || t.welcome.ownName, async () => {
            const found = await (api ? myTeams(api) : testTeams());
            return found?.[0]?.id ?? null;
        });

    return (
        <FormScreen bare onLayout={() => markScreenOpened("welcome")}>
            {chooses && door ? (
                <FirstPage
                    account={account}
                    door={door}
                    teams={teams}
                    requests={requests}
                    reason={reason}
                    problem={problem}
                    waits={waits}
                    onCheck={lookAgain}
                    onStart={startOwn}
                    onTeam={open}
                    onOther={leave}
                    leaving={leaving}
                />
            ) : (
                <>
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
                    {starting && !problem ? (
                        <View
                            style={{
                                alignItems: "center",
                                gap: spacing.md,
                                paddingVertical: spacing.lg,
                            }}
                        >
                            <ActivityIndicator accessibilityElementsHidden />
                            <ThemedText accessibilityLiveRegion="polite">
                                {t.welcome.settingUp}
                            </ThemedText>
                        </View>
                    ) : needsTeam && !teams && !problem ? (
                        <ActivityIndicator accessibilityLabel={t.welcome.loading} />
                    ) : null}
                    {ready ? (
                        <Button
                            variant="primary"
                            title={t.welcome.open}
                            onPress={() => {
                                if (!needsTeam || only) return void open(only?.id);
                                setTeams(null);
                                setAgreed(true);
                            }}
                        />
                    ) : null}
                    {needsTeam && teams && teams.length > 1 ? (
                        <TeamList teams={teams} onChoose={(id) => void open(id)} />
                    ) : null}
                    <Button
                        variant="link"
                        title={t.welcome.other}
                        busy={leaving}
                        onPress={leave}
                    />
                </>
            )}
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
            {/* The rows have the margins of a list of their own. */}
            <View style={{ marginHorizontal: -spacing.md }}>
                {teams.map((team, index) => (
                    <CardRow
                        key={team.id}
                        {...placeOf(index, teams.length)}
                        onSheet
                        indent={MARK + 12}
                        label={team.guest ? `${team.name}, ${t.welcome.guest}` : team.name}
                        onPress={() => onChoose(team.id)}
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                            minHeight: 52,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <Avatar {...markOf(team, teams)} size={MARK} onSheet />
                        <View style={{ flex: 1 }}>
                            <ThemedText>{team.name}</ThemedText>
                            {team.guest ? (
                                <ThemedText variant="secondary">{t.welcome.guest}</ThemedText>
                            ) : null}
                        </View>
                        <LineSymbol
                            name="chevron.forward"
                            size={14}
                            tintColor={colors.textTertiary}
                        />
                    </CardRow>
                ))}
            </View>
        </View>
    );
}
