/** The first page of a person who is signed in and in no team, with a reason to choose. */
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { GenosMark } from "@/components/genos-mark";
import { Notice } from "@/components/notice";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useInvitation } from "@/features/teams/invitation";
import { Asked, failureText, TeamEntry } from "@/features/teams/team-entry";
import type { Requests } from "@/features/teams/use-team-door";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { useTestPress } from "@/platform/test-press";
import { MIN_TOUCH, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { format } from "@shared/format";
import type { Account } from "@shared/session";
import type { NoWorkspace, TeamDoor } from "@shared/team-door";
import type { Team } from "@shared/teams";

export function FirstPage({
    account,
    door,
    teams,
    requests,
    reason,
    problem,
    waits,
    onCheck,
    onStart,
    onTeam,
    onOther,
    leaving,
}: {
    account: Account;
    door: TeamDoor;
    teams: readonly Team[];
    requests: Requests;
    reason: NoWorkspace | "failed" | "link" | null;
    /** The team could not be kept on the phone. */
    problem: string | null;
    /** Something was asked for, and its answer can come. */
    waits: boolean;
    onCheck: () => void;
    /** Makes the person's own team: its id, or null when none could be made. */
    onStart: () => Promise<string | null>;
    onTeam: (id: string) => Promise<unknown>;
    onOther: () => void;
    leaving: boolean;
}) {
    const t = useMessages();
    const w = t.welcome;
    const router = useRouter();
    const invited = useInvitation() !== null;
    /** "I have an invitation" was pressed, or the link of one was tapped. */
    const [joining, setJoining] = useState(false);
    // Kept: what shows the invitation takes it away once it has it.
    if (invited && !joining) setJoining(true);
    const [making, setMaking] = useState(false);
    const [failed, setFailed] = useState<string | null>(null);
    const running = useRef(false);

    const start = async () => {
        if (running.current) return;
        running.current = true;
        setMaking(true);
        setFailed(null);
        let wrong: string | null = null;
        try {
            const id = await onStart();
            if (id) await onTeam(id);
            else wrong = w.notSetUp;
        } catch (error) {
            log.error("session.own_team", { name: (error as Error).name });
            const offline = error instanceof ApiError && error.kind === "offline";
            wrong = offline ? failureText(t, error) : w.notSetUp;
        }
        running.current = false;
        setMaking(false);
        if (wrong) {
            setFailed(wrong);
            haptics.error();
        }
    };
    useTestPress("first-invitation", () => setJoining(true));

    const told =
        reason === "failed"
            ? w.notSetUp
            : reason === "invite"
              ? w.invited
              : reason === "join_request" && !requests.all.length
                ? w.asked
                : null;
    // A person who was invited came for that team, not for one of their own.
    const theirs = reason === "invite";
    return (
        <>
            <View style={{ gap: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.sm }}>
                <GenosMark size={56} />
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    // No single character left alone on a second line, as in Japanese.
                    lineBreakStrategyIOS="standard"
                >
                    {w.about}
                </ThemedText>
            </View>
            {told && !failed ? <Notice kind="info" text={told} /> : null}
            {problem ? <Notice kind="error" text={problem} /> : null}
            {joining ? (
                <>
                    <TeamEntry
                        door={door}
                        account={account}
                        teams={teams}
                        requests={requests}
                        joinOnly
                        onTeam={onTeam}
                    />
                    {waits ? <Button title={w.checkAgain} onPress={onCheck} /> : null}
                    <Button variant="link" title={w.back} onPress={() => setJoining(false)} />
                </>
            ) : (
                <>
                    {requests.all.length ? <Asked requests={requests.all} teams={teams} /> : null}
                    {waits ? <Button title={w.checkAgain} onPress={onCheck} /> : null}
                    {failed ? <Notice kind="error" text={failed} /> : null}
                    <Button
                        variant={theirs ? "neutral" : "primary"}
                        title={w.startOwn}
                        busy={making}
                        onPress={() => void start()}
                    />
                    <Button
                        variant={theirs ? "primary" : "neutral"}
                        title={w.invitation}
                        disabled={making}
                        onPress={() => setJoining(true)}
                    />
                </>
            )}
            <View style={{ alignItems: "center", paddingTop: spacing.xl }}>
                <ThemedText variant="footnote" selectable style={{ textAlign: "center" }}>
                    {format(t.account.signedInAs, { name: account.email })}
                </ThemedText>
                <Button variant="link" title={w.other} busy={leaving} onPress={onOther} />
                {/* The app with its settings never opens for who is in no team, and deleting the
                    account has to be possible from inside the app. */}
                <Press
                    accessibilityRole="button"
                    accessibilityLabel={w.deleteAccount}
                    onPress={() => router.push("/delete-account")}
                    style={{
                        minHeight: MIN_TOUCH,
                        justifyContent: "center",
                        paddingHorizontal: spacing.md,
                    }}
                >
                    <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                        {w.deleteAccount}
                    </ThemedText>
                </Press>
            </View>
        </>
    );
}
