/** The tasks and notes on the call: one line in the call for the newest, and the list of them. */
import { useIsFocused, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { CardRow, type Place, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { showToast } from "@/features/safety/toast";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { type SharedThing, thingKey } from "@shared/huddle-things";

import { nameOf, openCall, useCall } from "./huddle";
import { openThing, showThings } from "./open-huddle";
import { useCallIsHere, useThingTitle } from "./use-things";

const symbolOf = ({ kind }: SharedThing) => (kind === "task" ? "checklist" : "note.text");
const isMine = (thing: SharedThing, me: string | null | undefined) => thing.sharedBy === me;
const useMe = () => useCall()?.people.find((person) => person.isMe)?.userId;

/** Under the name of the call, only while something is on it. */
export function ThingsLine() {
    const call = useCall();
    const here = useCallIsHere();
    const [newest] = call?.things ?? [];
    return newest && here ? (
        <Line key={thingKey(newest)} newest={newest} more={call!.things.length - 1} />
    ) : null;
}

/** Said once each, not at every look at the call. */
let told = "";

function Line({ newest, more }: { newest: SharedThing; more: number }) {
    const t = useMessages().huddle.things;
    const mine = isMine(newest, useMe());
    const { title } = useThingTitle(newest);
    const words =
        title.state === "ready"
            ? title.title || t.untitled
            : title.state === "closed"
              ? newest.kind === "task"
                  ? t.cannotTask
                  : t.cannotNote
              : t.title;
    const said = format(t.shown, { title: words });
    const settled = title.state !== "loading";
    const key = thingKey(newest);
    useEffect(() => {
        if (!settled || told === key) return;
        told = key;
        if (!mine) announce(said);
    }, [settled, mine, said, key]);
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={more ? `${said}, +${more}` : said}
            onPress={showThings}
            style={{
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                marginHorizontal: spacing.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.accentSubtle,
            }}
        >
            <LineSymbol name={symbolOf(newest)} tintColor={colors.accentText} size={18} />
            <ThemedText
                variant="callout"
                numberOfLines={1}
                maxFontSizeMultiplier={2}
                style={{ flex: 1, fontWeight: "600" }}
            >
                {words}
            </ThemedText>
            {more ? (
                <ThemedText
                    variant="callout"
                    maxFontSizeMultiplier={2}
                    style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}
                >
                    {`+${more}`}
                </ThemedText>
            ) : null}
            <LineSymbol name="chevron.right" tintColor={colors.textTertiary} size={14} />
        </Press>
    );
}

export function ThingsSheet({ onReady }: { onReady?: () => void }) {
    const t = useMessages().huddle.things;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const focused = useIsFocused();
    const call = useCall();
    const over = !call || call.phase === "moved";
    useEffect(() => {
        if (over && focused) router.back();
    }, [over, focused, router]);
    const [first] = call?.things ?? [];
    useTestPress("call-thing", first ? () => openThing(first) : null);
    const there = !!call;
    useEffect(() => {
        if (there) onReady?.();
    }, [there, onReady]);
    if (!call || over) return null;
    const { things } = call;
    return (
        <>
            <SheetClose />
            <ScrollView
                contentContainerStyle={{
                    paddingTop: spacing.sm,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                {things.map((thing, at) => (
                    <Row key={thingKey(thing)} thing={thing} place={placeOf(at, things.length)} />
                ))}
                {things.length ? null : (
                    <ThemedText
                        variant="secondary"
                        style={{ textAlign: "center", padding: spacing.md }}
                    >
                        {t.none}
                    </ThemedText>
                )}
            </ScrollView>
        </>
    );
}

const ICON = 22;

function Row({ thing, place }: { thing: SharedThing; place: Place }) {
    const all = useMessages();
    const t = all.huddle.things;
    const { title, again } = useThingTitle(thing);
    const mine = isMine(thing, useMe());
    const isTask = thing.kind === "task";
    const words = {
        ready: title.state === "ready" ? title.title || t.untitled : "",
        loading: all.loading,
        closed: isTask ? t.cannotTask : t.cannotNote,
        failed: t.loadFailed,
    }[title.state];
    const from = mine
        ? isTask
            ? t.taskByYou
            : t.noteByYou
        : format(isTask ? t.taskBy : t.noteBy, {
              name: nameOf(thing.sharedBy) ?? all.huddle.people.someone,
          });
    const [going, setGoing] = useState(false);
    const asked = useRef(false);
    const takeOff = async () => {
        if (asked.current) return;
        asked.current = true;
        haptics.selection();
        setGoing(true);
        const failed = await openCall()?.takeOff(thing);
        asked.current = false;
        setGoing(false);
        if (!failed) return;
        haptics.error();
        showToast({ text: t.failed, tone: "problem" });
    };
    // What somebody else put there goes for everyone: asked first.
    const askOff = () =>
        mine
            ? void takeOff()
            : Alert.alert(t.askTakeOff, words, [
                  { text: all.chat.cancel, style: "cancel" },
                  { text: t.takeOff, style: "destructive", onPress: () => void takeOff() },
              ]);
    return (
        <CardRow
            {...place}
            onSheet
            indent={ICON + 12}
            label={`${words}, ${from}`}
            onPress={
                title.state === "ready"
                    ? () => openThing(thing)
                    : title.state === "failed"
                      ? again
                      : undefined
            }
            spoken={{
                accessibilityActions: [{ name: "takeOff", label: t.takeOff }],
                onAccessibilityAction: askOff,
            }}
            style={{ paddingEnd: 0 }}
        >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <LineSymbol
                    name={title.state === "closed" ? "lock" : symbolOf(thing)}
                    tintColor={colors.accentText}
                    size={ICON}
                />
                <View style={{ flex: 1, gap: 2, paddingVertical: spacing.sm }}>
                    <ThemedText
                        numberOfLines={3}
                        style={title.state === "ready" ? null : { color: colors.textSecondary }}
                    >
                        {words}
                    </ThemedText>
                    <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                        {from}
                    </ThemedText>
                </View>
                <Press
                    accessibilityRole="button"
                    accessibilityLabel={t.takeOff}
                    accessibilityState={{ busy: going, disabled: going }}
                    onPress={askOff}
                    style={{
                        width: MIN_TOUCH,
                        height: MIN_TOUCH,
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    {going ? (
                        <ActivityIndicator color={colors.textSecondary} />
                    ) : (
                        <SymbolView name="xmark" tintColor={colors.textSecondary} size={16} />
                    )}
                </Press>
            </View>
        </CardRow>
    );
}
