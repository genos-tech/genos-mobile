import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { openPersonUnder } from "@/features/people/open-person";
import { usePerson } from "@/features/people/use-people";
import { useSafetyOn } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import { useSize } from "@/platform/size";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { statusNow } from "@shared/my-profile";
import { myTeams } from "@shared/teams";

import { api, session, useSessionState } from "./session";
import { testTeams } from "./test-session";

const PICTURE = 56;
const ICON = 22;
const GAP = 12;
const ONLY: Place = { first: true, last: true };

/** Who is signed in and for which team, the settings, and signing out. */
export function AccountScreen() {
    const t = useMessages();
    const router = useRouter();
    const state = useSessionState();
    const size = useSize(() => markScreenOpened("account"));
    const large = useLargeText();
    const [leaving, setLeaving] = useState(false);
    const safetyOn = useSafetyOn();
    const account = state.status === "signed-in" ? state.account : null;
    // A guest is not in the list, so what they have now could not be shown nor cleared.
    const { person } = usePerson(account?.userId ?? "");
    const [now] = useState(Date.now);
    const status = statusNow(person, now);
    const team = useTeamName(account?.teamId ?? null);
    const leave = () =>
        Alert.alert(t.account.leave.title, t.account.leave.body, [
            { text: t.chat.cancel, style: "cancel" },
            {
                text: t.account.signOut,
                style: "destructive",
                onPress: () => {
                    setLeaving(true);
                    void session.signOut();
                },
            },
        ]);
    return (
        <ScrollView
            {...size}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.raised }}
            contentContainerStyle={{ gap: spacing.lg, paddingVertical: spacing.md }}
        >
            <View>
                <CardRow
                    first
                    last={!person && team === null}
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
                        onSheet
                    />
                    <View style={{ flex: large ? undefined : 1, gap: 2 }}>
                        <ThemedText variant="title3">{account?.name}</ThemedText>
                        <ThemedText variant="secondary">{account?.email}</ThemedText>
                    </View>
                    {large ? null : <Chevron />}
                </CardRow>
                {person ? (
                    <Row
                        place={{ first: false, last: team === null }}
                        icon="face.smiling"
                        text={t.status.title}
                        value={status || t.status.empty}
                        onPress={() => router.push("/status")}
                    />
                ) : null}
                {team === null ? null : (
                    <Row
                        place={{ first: false, last: true }}
                        icon="person.2"
                        text={t.account.team}
                        value={team}
                        onPress={() => {
                            router.back();
                            router.push("/team");
                        }}
                    />
                )}
            </View>
            <Row
                place={ONLY}
                icon="gearshape"
                text={t.account.settings}
                onPress={() => router.push("/settings")}
            />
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

function Chevron() {
    return (
        <SymbolView
            name="chevron.forward"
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
    danger,
    busy,
    onPress,
}: {
    place: Place;
    icon: SymbolViewProps["name"];
    text: string;
    value?: string;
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
                {onPress ? <Chevron /> : null}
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
