/** Who is in the call, and who of its chat is not and can be rung into it, one by one. */
import { Stack, useIsFocused, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState, useRef } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { Notice } from "@/components/notice";
import { CardRow, type Place, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { CallPerson } from "@shared/huddle-call";

import { nameOf, openCall, type Picture, useCall, useLiveHuddle } from "./huddle";
import { Emoji } from "./signal-marks";
import { useEverySecond } from "./time";

const FACE = 36;
/** From this many on, a list that can be searched has its field. */
const SEARCH_FROM = 9;

type Row =
    | { key: string; heading: string; count: number }
    /** Why nobody to ring is listed. */
    | { key: string; standing: true }
    | { key: string; here: CallPerson<Picture>; name: string; place: Place }
    | { key: string; away: string; name: string; place: Place };

/** Asked again when somebody comes or goes. Null until there is an answer. */
function useRingable(who: string) {
    const [ids, setIds] = useState<readonly string[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [tries, setTries] = useState(0);
    useEffect(() => {
        let stale = false;
        openCall()
            ?.ringable()
            .then(
                (found) => {
                    if (stale) return;
                    setIds(found);
                    setFailed(false);
                },
                () => !stale && setFailed(true)
            );
        return () => {
            stale = true;
        };
    }, [who, tries]);
    return { ids, failed, again: () => setTries((n) => n + 1) };
}

export function PeopleSheet({ onReady }: { onReady?: () => void }) {
    const t = useMessages().huddle;
    const words = t.invite;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const focused = useIsFocused();
    const call = useCall();
    const live = useLiveHuddle(call?.channelId ?? "");
    const [query, setQuery] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    /** Who is being rung: the button shows it until the server has answered. */
    const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
    const asked = useRef(new Set<string>());

    const people = useMemo(() => call?.people ?? [], [call?.people]);
    // As this phone sees it and as the server does: either one changes the list.
    const who = [...people, ...(live?.participants ?? [])]
        .map(({ id }) => id)
        .sort()
        .join();
    const { ids, failed, again } = useRingable(who);
    const ready = ids !== null || failed;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    // The call ended, or goes on at another device: nobody can be rung from here.
    const over = !call || call.phase === "moved";
    useEffect(() => {
        if (over && focused) router.back();
    }, [over, focused, router]);
    if (!call || over) return null;

    const inCall = new Set(people.map((person) => person.userId));
    const away = (ids ?? [])
        .filter((id) => !inCall.has(id))
        .map((id) => ({ id, name: nameOf(id) ?? t.people.someone }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const wanted = query.trim().toLocaleLowerCase();
    const isWanted = ({ name }: { name: string }) => name.toLocaleLowerCase().includes(wanted);
    const shownHere = people
        .map((person) => ({
            person,
            name: person.isMe ? t.people.you : (nameOf(person.userId) ?? t.people.someone),
        }))
        .filter(isWanted)
        // Who wants to say something stands first.
        .sort((a, b) => Number(b.person.handUp) - Number(a.person.handUp));
    const shownAway = away.filter(isWanted);
    const here: Row[] = shownHere.map(({ person, name }, at) => ({
        key: person.id,
        here: person,
        name,
        place: placeOf(at, shownHere.length),
    }));
    if (here.length) here.unshift({ key: "here", heading: words.inCall, count: here.length });
    const missing: Row[] = shownAway.map(({ id, name }, at) => ({
        key: `away ${id}`,
        away: id,
        name,
        place: placeOf(at, shownAway.length),
    }));
    if (missing.length || !wanted) {
        missing.unshift({ key: "away", heading: words.notHere, count: missing.length });
    }
    if (failed || !away.length) missing.push({ key: "standing", standing: true });
    // The call shows who is in it, so those to ring stand first: the sheet opens at half height.
    const everyone = ids !== null && !failed && !away.length;
    const rows = everyone ? [...here, ...missing] : [...missing, ...here];

    const ring = async (userId: string, name: string) => {
        if (asked.current.has(userId)) return;
        asked.current.add(userId);
        haptics.selection();
        setProblem(null);
        setAsking(new Set(asked.current));
        const why = await openCall()?.ring(userId);
        asked.current.delete(userId);
        setAsking(new Set(asked.current));
        if (!why) return;
        haptics.error();
        setProblem(why === "tooMany" ? words.tooMany : format(words.ringFailed, { name }));
    };

    return (
        <>
            <SheetClose />
            {people.length + away.length >= SEARCH_FROM ? (
                <Stack.SearchBar
                    placeholder={words.search}
                    placement="stacked"
                    hideWhenScrolling={false}
                    autoCapitalize="none"
                    onChangeText={(event) => setQuery(event.nativeEvent.text)}
                    onCancelButtonPress={() => setQuery("")}
                />
            ) : null}
            <FlatList
                data={rows}
                keyExtractor={({ key }) => key}
                contentInsetAdjustmentBehavior="automatic"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: insets.bottom + spacing.md }}
                ListHeaderComponent={
                    problem ? (
                        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
                            <Notice kind="error" text={problem} />
                        </View>
                    ) : undefined
                }
                renderItem={({ item }) =>
                    "heading" in item ? (
                        <Heading text={item.heading} count={item.count} />
                    ) : "standing" in item ? (
                        <Standing failed={failed} loading={ids === null} onAgain={again} />
                    ) : "here" in item ? (
                        <Here person={item.here} name={item.name} place={item.place} />
                    ) : (
                        <Away
                            name={item.name}
                            userId={item.away}
                            place={item.place}
                            until={call.rung.get(item.away)}
                            busy={asking.has(item.away)}
                            onRing={() => void ring(item.away, item.name)}
                        />
                    )
                }
            />
        </>
    );
}

function Standing({
    failed,
    loading,
    onAgain,
}: {
    failed: boolean;
    loading: boolean;
    onAgain: () => void;
}) {
    const words = useMessages().huddle.invite;
    if (!failed && loading) return <ActivityIndicator style={{ padding: spacing.md }} />;
    return (
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.md }}>
            <ThemedText variant="secondary">
                {failed ? words.loadFailed : words.everyoneHere}
            </ThemedText>
            {failed ? (
                <Button
                    onSheet
                    title={words.tryAgain}
                    onPress={onAgain}
                    style={{ alignSelf: "flex-start" }}
                />
            ) : null}
        </View>
    );
}

const LINE = {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingVertical: spacing.sm,
} as const;

function Here({
    person,
    name,
    place,
}: {
    person: CallPerson<Picture>;
    name: string;
    place: Place;
}) {
    const t = useMessages().huddle;
    const scale = useIconScale();
    const said = [
        person.micOn ? name : format(t.people.muted, { name }),
        person.handUp && t.signals.handUp,
    ];
    return (
        <CardRow {...place} onSheet indent={FACE + 12} label={said.filter(Boolean).join(", ")}>
            <View style={LINE}>
                <Avatar name={name} userId={person.userId ?? undefined} size={FACE} onSheet />
                <ThemedText style={{ flex: 1 }}>{name}</ThemedText>
                {person.handUp ? <Emoji value="✋" size={20} /> : null}
                {person.micOn ? null : (
                    <SymbolView
                        name="mic.slash.fill"
                        tintColor={colors.danger}
                        size={18 * scale}
                    />
                )}
            </View>
        </CardRow>
    );
}

/** `until`: when it stops ringing at this person's devices. The server rings nobody sooner again. */
function Away({
    name,
    userId,
    place,
    until,
    busy,
    onRing,
}: {
    name: string;
    userId: string;
    place: Place;
    until?: number;
    busy: boolean;
    onRing: () => void;
}) {
    const words = useMessages().huddle.invite;
    const large = useLargeText();
    return (
        <CardRow {...place} onSheet apart indent={FACE + 12}>
            <View style={[LINE, large && { flexWrap: "wrap" }]}>
                <Avatar name={name} userId={userId} size={FACE} onSheet />
                <ThemedText style={large ? { flexBasis: "60%", flexGrow: 1 } : { flex: 1 }}>
                    {name}
                </ThemedText>
                {/* On a line of its own it starts where the name does. */}
                <View style={large && { flexBasis: "100%", paddingStart: FACE + LINE.gap }}>
                    {until === undefined ? (
                        <RingButton name={name} busy={busy} onPress={onRing} />
                    ) : (
                        <Rings until={until} name={name} onRing={onRing} label={words.ringing} />
                    )}
                </View>
            </View>
        </CardRow>
    );
}

function RingButton({
    name,
    busy,
    onPress,
}: {
    name: string;
    busy?: boolean;
    onPress: () => void;
}) {
    const words = useMessages().huddle.invite;
    return (
        <Button
            small
            variant="link"
            title={words.ring}
            spoken={format(words.ringName, { name })}
            icon={<SymbolView name="bell.fill" tintColor={colors.accentText} size={16} />}
            busy={busy}
            onPress={onPress}
        />
    );
}

/** In the button's place until the ringing is over. Only this part counts the seconds. */
function Rings({
    until,
    name,
    label,
    onRing,
}: {
    until: number;
    name: string;
    label: string;
    onRing: () => void;
}) {
    const now = useEverySecond();
    if (now >= until) return <RingButton name={name} onPress={onRing} />;
    return (
        <View
            accessible
            accessibilityLiveRegion="polite"
            accessibilityLabel={label}
            style={{ minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: 6 }}
        >
            <SymbolView
                name="bell.and.waves.left.and.right.fill"
                tintColor={colors.accentText}
                size={18}
            />
            <ThemedText variant="secondary">{label}</ThemedText>
        </View>
    );
}
