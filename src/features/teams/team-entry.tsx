/** Join a team or create one, on a screen of its own; on the first page only the way to join. */
import { useEffect, useRef, useState } from "react";
import { Keyboard, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { Notice } from "@/components/notice";
import { Segments } from "@/components/segments";
import { ROW_START } from "@/components/rows";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { type Messages, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, radius, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { format } from "@shared/format";
import type { Account } from "@shared/session";
import {
    type FoundTeam,
    type Invitation,
    invitationAddress,
    type JoinRequest,
    readEntry,
    type TeamDoor,
} from "@shared/team-door";
import type { Team } from "@shared/teams";

import { invitationShown, useInvitation } from "./invitation";
import type { Requests } from "./use-team-door";

const MARK = 44;

type Way = "join" | "create";
type Found =
    | { kind: "team"; team: FoundTeam }
    | { kind: "mine"; team: FoundTeam }
    | { kind: "invitation"; invitation: Invitation };

export const failureText = (t: Messages, error: unknown): string =>
    error instanceof ApiError && error.kind === "offline"
        ? t.signInProblem.offline
        : t.joinTeam.failed;

export function TeamEntry({
    door,
    account,
    teams,
    requests,
    joinOnly = false,
    onTeam,
}: {
    door: TeamDoor;
    account: Account;
    /** Those the person is in. */
    teams: readonly Team[];
    requests: Requests;
    /** For a person who chose "I have an invitation": they are not offered to create one. */
    joinOnly?: boolean;
    /** Opens it. The person is in it by now. */
    onTeam: (id: string) => Promise<unknown>;
}) {
    const messages = useMessages();
    const t = messages.joinTeam;
    const [way, setWay] = useState<Way>("join");
    // Both stay while the person looks at the other way.
    const [entry, setEntry] = useState("");
    const [name, setName] = useState("");
    const [sample, setSample] = useState(true);
    const [found, setFound] = useState<Found | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const running = useRef(false);

    const change = (text: string) => {
        setEntry(text);
        setFound(null);
        setProblem(null);
    };
    const tell = (text: string) => {
        setProblem(text);
        haptics.error();
    };
    /** One thing at a time, and the fields wait with it. What it returns is what went wrong. */
    const run = async (what: () => Promise<string | null | void>) => {
        if (running.current) return;
        running.current = true;
        setBusy(true);
        setProblem(null);
        try {
            const wrong = await what();
            if (wrong) tell(wrong);
        } catch (error) {
            log.error("teams.entry", { name: (error as Error).name });
            tell(failureText(messages, error));
        } finally {
            running.current = false;
            setBusy(false);
        }
    };

    const find = (text = entry) =>
        run(async () => {
            const read = readEntry(text);
            if (!read) return text.trim() ? t.notAnId : t.noEntry;
            if (read.kind === "team") {
                const team = await door.find(read.id);
                if (!team) return t.noSuchTeam;
                if (team.id === account.teamId) return t.already;
                const mine = teams.some(({ id }) => id === team.id);
                setFound({ kind: mine ? "mine" : "team", team });
            } else {
                const invitation = await door.invitation(read.token);
                if (!invitation) return t.invitationOver;
                const { email } = invitation;
                if (email && email.toLowerCase() !== account.email.toLowerCase()) {
                    return format(t.otherAddress, { email });
                }
                setFound({ kind: "invitation", invitation });
            }
            Keyboard.dismiss();
        });

    const enter = (what: Found) =>
        run(async () => {
            if (what.kind === "mine") return void (await onTeam(what.team.id));
            if (what.kind === "invitation") {
                const id = await door.accept(what.invitation);
                if (!id) return t.invitationOver;
                haptics.success();
                return void (await onTeam(id));
            }
            const { id, name: team } = what.team;
            const answer = await door.ask({ id, name: team }).catch((error: unknown) => {
                if (error instanceof ApiError && error.kind === "not-found") return "gone";
                throw error;
            });
            if (answer === "gone") return t.noSuchTeam;
            if (answer === "member") return void (await onTeam(id));
            change("");
            requests.add({ teamId: id, name: team, state: "waiting" });
            haptics.success();
            announce(`${team}, ${t.waiting}`);
        });

    const create = () =>
        run(async () => {
            const title = name.replace(/\s+/g, " ").trim();
            if (!title) return t.noName;
            Keyboard.dismiss();
            const id = await door.create(title, sample);
            if (!id) return t.nameTaken;
            haptics.success();
            await onTeam(id);
        });

    const putIn = (text: string) => {
        change(text);
        return find(text);
    };
    // The link of an invitation was tapped: looked up as if it had been put in here. It is taken
    // only when the person says so.
    const invited = useInvitation();
    const open = useRef(putIn);
    useEffect(() => {
        open.current = putIn;
    });
    useEffect(() => {
        if (!invited || busy) return;
        const timer = setTimeout(() => {
            invitationShown();
            setWay("join");
            void open.current(invitationAddress(invited));
        });
        return () => clearTimeout(timer);
    }, [invited, busy]);
    useTestPress("team-find", () => putIn("5f0c8a52-93b7-4f0e-9a53-0d6c2b1e7f48"));
    useTestPress("team-invited", () => putIn("https://genosai.dev/accept-invite?token=test"));
    useTestPress("team-create", () => setWay("create"));

    const notice = problem ? <Notice kind="error" text={problem} /> : null;
    return (
        <View style={{ gap: spacing.md }}>
            {requests.all.length ? <Asked requests={requests.all} teams={teams} /> : null}
            {joinOnly ? null : (
                <View style={{ flexDirection: "row" }}>
                    <Segments
                        options={[
                            { value: "join", label: t.join, icon: "person.badge.plus" },
                            { value: "create", label: t.create, icon: "plus" },
                        ]}
                        value={way}
                        onChange={(next) => {
                            if (running.current) return;
                            setProblem(null);
                            setWay(next);
                        }}
                    />
                </View>
            )}
            {way === "join" ? (
                <>
                    <View style={{ gap: spacing.sm }}>
                        <TextField
                            label={t.entry}
                            value={entry}
                            onChangeText={change}
                            onSubmitEditing={() => void find()}
                            editable={!busy}
                            autoCapitalize="none"
                            autoCorrect={false}
                            spellCheck={false}
                            clearButtonMode="while-editing"
                            returnKeyType="search"
                        />
                        {found ? null : (
                            <ThemedText
                                variant="footnote"
                                style={{ paddingHorizontal: ROW_START }}
                            >
                                {t.entryHint}
                            </ThemedText>
                        )}
                    </View>
                    {found ? <FoundCard found={found} /> : null}
                    {notice}
                    <Button
                        variant="primary"
                        title={found ? t.enter[found.kind] : t.find}
                        busy={busy}
                        onPress={() => void (found ? enter(found) : find())}
                    />
                    {found?.kind === "team" ? (
                        <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                            {t.ownerAgrees}
                        </ThemedText>
                    ) : null}
                </>
            ) : (
                <>
                    <TextField
                        label={t.name}
                        value={name}
                        onChangeText={(text) => {
                            setName(text);
                            setProblem(null);
                        }}
                        onSubmitEditing={() => void create()}
                        editable={!busy}
                        autoCapitalize="words"
                        returnKeyType="done"
                    />
                    <Card>
                        <SwitchRow
                            title={t.sample}
                            hint={t.sampleHint}
                            value={sample}
                            first
                            onChange={(on) => {
                                if (!running.current) setSample(on);
                            }}
                        />
                    </Card>
                    {notice}
                    <Button
                        variant="primary"
                        title={t.createTeam}
                        busy={busy}
                        onPress={() => void create()}
                    />
                </>
            )}
        </View>
    );
}

/**
 * Which team it is, before anything is sent: its name and picture. A team's own address is made
 * by the machine and tells a person nothing, so it is not shown.
 */
function FoundCard({ found }: { found: Found }) {
    const t = useMessages().joinTeam;
    if (found.kind !== "invitation") {
        const { name, picture } = found.team;
        return <TeamRow name={name} picture={picture} label={name} />;
    }
    const { name } = found.invitation;
    return (
        <TeamRow name={name} label={`${name}, ${t.invited}`}>
            <ThemedText variant="footnote">{t.invited}</ThemedText>
        </TeamRow>
    );
}

/** What the person asked for, first of all: it is what they came back to look at. */
export function Asked({ requests, teams }: { requests: JoinRequest[]; teams: readonly Team[] }) {
    const t = useMessages().joinTeam;
    const open = requests.filter(({ teamId }) => !teams.some(({ id }) => id === teamId));
    return open.map(({ teamId, name, state }) => (
        <TeamRow key={teamId} name={name} label={`${name}, ${t[state]}`}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                <LineSymbol
                    name={state === "waiting" ? "clock" : "xmark.circle"}
                    size={14}
                    tintColor={colors.textSecondary}
                />
                <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                    {t[state]}
                </ThemedText>
            </View>
        </TeamRow>
    ));
}

function TeamRow({
    name,
    picture = "",
    label,
    children,
}: {
    name: string;
    picture?: string;
    label: string;
    children?: React.ReactNode;
}) {
    return (
        <View
            accessible
            accessibilityLabel={label}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                padding: spacing.md,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.sheetFill,
            }}
        >
            <Avatar kind="team" name={name} path={picture} size={MARK} onSheet />
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText variant="headline">{name}</ThemedText>
                {children}
            </View>
        </View>
    );
}
