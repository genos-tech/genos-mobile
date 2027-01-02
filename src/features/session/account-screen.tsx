import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Linking,
    ScrollView,
    type ScrollViewInstance,
    View,
} from "react-native";

import { Avatar } from "@/components/avatar";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useOnline } from "@/features/chats/use-chats";
import { sendHeldAnswers, useDataState } from "@/features/data/data";
import { useHuddlesOn } from "@/features/huddle/huddle";
import { openPersonUnder } from "@/features/people/open-person";
import { PresenceRow } from "@/features/people/presence-row";
import { usePerson } from "@/features/people/use-people";
import { useSafetyOn } from "@/features/safety/use-safety";
import { useChooseTeam } from "@/features/teams/choose-team";
import { useTeams } from "@/features/teams/use-teams";
import { useMessages } from "@/i18n";
import { openWebsite } from "@/platform/browser";
import { pushBuilt } from "@/platform/push";
import { SOUNDS, useChosenSound } from "@/platform/push-sound";
import { useSize } from "@/platform/size";
import { markScreenOpened } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { statusNow } from "@shared/my-profile";
import { myTeams } from "@shared/teams";

import { breakableAddress } from "./breakable-address";
import { api, session, useSessionState } from "./session";
import { testTeams } from "./test-session";
import { useAiApps } from "./use-ai-apps";

const PICTURE = 56;
const ICON = 22;
const GAP = 12;
const ONLY: Place = { first: true, last: true };

/** Who is signed in and for which team, the settings, and signing out. */
/** The published way to reach Genos, which the App Store asks of an app with people's content. */
const SUPPORT_ADDRESS = "genos.support@genosai.dev";

export function AccountScreen() {
    const t = useMessages();
    const legal = t.appleAccount;
    const router = useRouter();
    const state = useSessionState();
    const size = useSize(() => markScreenOpened("account"));
    const large = useLargeText();
    const [leaving, setLeaving] = useState(false);
    const safetyOn = useSafetyOn();
    const huddlesOn = useHuddlesOn();
    const sound = useChosenSound();
    const aiApps = useAiApps();
    const account = state.status === "signed-in" ? state.account : null;
    // A guest is not in the list, so what they have now could not be shown nor cleared.
    const { person } = usePerson(account?.userId ?? "");
    const online = useOnline();
    const [now] = useState(Date.now);
    const status = statusNow(person, now);
    const asked = useTeamName(account?.teamId ?? null);
    /** With several teams it is known without a connection, and the way to the others stays. */
    const team = useTeams().open?.name ?? asked;
    /** Only with several teams. */
    const choose = useChooseTeam();
    const toTeam = () => {
        router.back();
        router.push("/team");
    };
    const page = useRef<ScrollViewInstance>(null);
    useTestPress("account-end", () => page.current?.scrollToEnd({ animated: false }));
    const words = t.account.leave;
    const leave = () =>
        Alert.alert(words.title, choose ? words.bodyTeams : words.body, [
            { text: t.chat.cancel, style: "cancel" },
            {
                text: t.account.signOut,
                style: "destructive",
                onPress: () => {
                    setLeaving(true);
                    void sendHeldAnswers().finally(() => session.signOut());
                },
            },
        ]);
    return (
        <ScrollView
            {...size}
            ref={page}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.raised }}
            contentContainerStyle={{ gap: spacing.lg, paddingVertical: spacing.md }}
        >
            <View>
                <CardRow
                    first
                    last={false}
                    onSheet
                    label={[
                        format(t.account.signedInAs, { name: account?.name ?? "" }),
                        account?.email,
                    ].join(", ")}
                    onPress={
                        account ? () => openPersonUnder(account.userId, account.name) : undefined
                    }
                    style={{
                        flexDirection: large ? "column" : "row",
                        alignItems: large ? "flex-start" : "center",
                        gap: GAP,
                        paddingVertical: GAP,
                    }}
                >
                    <Avatar
                        name={account?.name ?? ""}
                        size={PICTURE}
                        userId={account?.userId}
                        online={online.has(account?.userId ?? "")}
                        onSheet
                    />
                    <View style={{ flex: large ? undefined : 1, gap: 2 }}>
                        <ThemedText variant="title3">{account?.name}</ThemedText>
                        <ThemedText variant="secondary">
                            {breakableAddress(account?.email ?? "")}
                        </ThemedText>
                    </View>
                    {large ? null : <Chevron />}
                </CardRow>
                <PresenceRow place={{ first: false, last: false }} onSheet />
                {person ? (
                    <Row
                        place={{ first: false, last: false }}
                        icon="face.smiling"
                        text={t.status.title}
                        value={status || t.status.empty}
                        onPress={() => router.push("/status")}
                    />
                ) : null}
                {team === null ? null : (
                    <Row
                        place={{ first: false, last: false }}
                        icon="person.2"
                        text={t.account.team}
                        value={team}
                        chooses={!!choose}
                        onPress={choose ?? toTeam}
                    />
                )}
                {team !== null && choose ? (
                    <Row
                        place={{ first: false, last: false }}
                        icon="info.circle"
                        text={t.teams.about}
                        onPress={toTeam}
                    />
                ) : null}
                {/* Also for who is in one: a new person has a workspace of their own at once. */}
                <Row
                    place={{ first: false, last: true }}
                    icon="plus"
                    text={t.joinTeam.title}
                    onPress={() => router.push("/join-team")}
                />
            </View>
            <View>
                {/* What Genos is for: without one, nothing records itself. */}
                <Row
                    place={{ first: true, last: false }}
                    icon="puzzlepiece.extension"
                    text={t.account.aiApps}
                    value={aiApps ? aiApps.join(", ") || t.account.noAiApps : undefined}
                    onPress={() => router.push("/settings?tab=aiApps")}
                />
                <Row
                    place={{ first: false, last: !pushBuilt && !huddlesOn }}
                    icon="gearshape"
                    text={t.account.settings}
                    onPress={() => router.push("/settings")}
                />
                {/* Without notifications in the build there is nothing that sounds. */}
                {pushBuilt ? (
                    <Row
                        place={{ first: false, last: !huddlesOn }}
                        icon="speaker.wave.2"
                        text={t.sound.row}
                        value={SOUNDS.find(({ id }) => id === sound)?.name ?? t.sound.system}
                        onPress={() => router.push("/notification-sound")}
                    />
                ) : null}
                {huddlesOn ? (
                    <Row
                        place={{ first: false, last: true }}
                        icon={icons.huddle}
                        text={t.huddle.settings.title}
                        onPress={() => router.push("/huddle-settings")}
                    />
                ) : null}
            </View>
            {safetyOn ? (
                <Row
                    place={ONLY}
                    icon="nosign"
                    text={t.safety.people.title}
                    onPress={() => router.push("/blocked")}
                />
            ) : null}
            <Row
                place={ONLY}
                icon="envelope"
                text={t.account.support.row}
                onPress={() =>
                    void Linking.openURL(`mailto:${SUPPORT_ADDRESS}`).catch(() =>
                        Alert.alert(SUPPORT_ADDRESS, t.account.support.noMail, [
                            { text: t.account.support.close, style: "cancel" },
                            {
                                text: t.account.support.copy,
                                onPress: () => void Clipboard.setStringAsync(SUPPORT_ADDRESS),
                            },
                        ])
                    )
                }
            />
            {/* The App Store wants the privacy policy in the app, not only on its page. */}
            <View>
                <Row
                    place={{ first: true, last: false }}
                    icon="hand.raised"
                    text={legal.privacy}
                    onPress={() => void openWebsite("/privacy")}
                />
                <Row
                    place={{ first: false, last: true }}
                    icon="doc.text"
                    text={legal.terms}
                    onPress={() => void openWebsite("/terms")}
                />
            </View>
            <Row
                place={ONLY}
                icon="rectangle.portrait.and.arrow.right"
                text={t.account.signOut}
                danger
                busy={leaving}
                onPress={leave}
            />
        </ScrollView>
    );
}

/** Its name, empty until it is known, and null when it cannot be known now. */
function useTeamName(id: string | null): string | null {
    const [name, setName] = useState<string | null>("");
    const data = useDataState();
    const profiles = data.status === "ready" ? data.data.teamProfiles : null;
    useEffect(() => {
        let current = true;
        const asked = api ? myTeams(api) : testTeams();
        const found = asked?.then((teams) => teams.find((team) => team.id === id)?.name || null);
        void (found ?? Promise.resolve(null))
            .catch(() => null)
            // As it was the last time: its page opens without a connection too.
            .then(async (name) => {
                const recent = profiles?.recent()?.name;
                if (recent ?? name) return recent ?? name;
                await profiles?.open().catch(() => {});
                return profiles?.team()?.name ?? null;
            })
            .then((name) => {
                if (current) setName(name);
            });
        return () => {
            current = false;
        };
    }, [id, profiles]);
    return name;
}

/** `chooses`: it opens a list to choose from, not a page. */
function Chevron({ chooses }: { chooses?: boolean }) {
    return (
        <SymbolView
            name={chooses ? "chevron.up.chevron.down" : "chevron.forward"}
            tintColor={colors.textTertiary}
            size={14 * useIconScale()}
        />
    );
}

function Row({
    place,
    icon,
    text,
    value,
    chooses,
    danger,
    busy,
    onPress,
}: {
    place: Place;
    icon: SymbolViewProps["name"];
    text: string;
    value?: string;
    /** The value is one of several, and it opens the list of them. */
    chooses?: boolean;
    danger?: boolean;
    busy?: boolean;
    /** Left out for a row that only says something. */
    onPress?: () => void;
}) {
    const scale = useIconScale();
    const large = useLargeText();
    const color = danger ? colors.danger : colors.text;
    let end: ReactNode = null;
    if (busy) end = <ActivityIndicator color={colors.textSecondary} />;
    else if (value !== undefined) {
        end = (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1 }}>
                <ThemedText style={{ flexShrink: 1, color: colors.textSecondary }}>
                    {value}
                </ThemedText>
                {onPress ? <Chevron chooses={chooses} /> : null}
            </View>
        );
    } else if (!danger) {
        end = <Chevron />;
    }
    return (
        <CardRow
            {...place}
            onSheet
            indent={ICON * scale + GAP}
            label={value ? `${text}, ${value}` : text}
            busy={busy}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: 52,
                paddingVertical: spacing.sm,
            }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>
                <SymbolView
                    name={icon}
                    tintColor={danger ? colors.danger : colors.textSecondary}
                    size={ICON * scale}
                />
            </View>
            <View
                style={{
                    flex: 1,
                    flexDirection: large ? "column" : "row",
                    justifyContent: "space-between",
                    alignItems: large ? "flex-start" : "center",
                    columnGap: spacing.md,
                }}
            >
                <ThemedText style={{ color }}>{text}</ThemedText>
                {end}
            </View>
        </CardRow>
    );
}
