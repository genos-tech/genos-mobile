/**
 * Somebody calls, or did: over everything, sheets too. It rings with short vibrations. The sound
 * comes with the notification.
 */
import { SymbolView } from "expo-symbols";
import { type ReactNode, useEffect } from "react";
import { Platform, Vibration, View } from "react-native";
import Animated, { FadeInUp, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useChat } from "@/features/chats/use-chats";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { colors, motion, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import type { Ring } from "@shared/huddles";

import { nameOf, openHuddles, useCall, useNotices, useRings } from "./huddle";
import { goToHuddle } from "./open-huddle";
import { useAnsweredOnPhone, useRingingOnPhone } from "./phone-host";

const COMES = FadeInUp.duration(motion.move).reduceMotion(ReduceMotion.System);
/** A pause, a buzz. iOS gives each buzz its own length. */
const BUZZ = [0, 400, 1600];

/** What rings comes first. One at a time: the next one shows when this one is put away. */
const firstOf = (rings: readonly Ring[]): Ring | undefined =>
    rings.find((ring) => ring.state === "ringing") ?? rings[0];

/** Not the one that iOS's own call screen shows. */
function useShownRings(): readonly Ring[] {
    const onPhone = useRingingOnPhone();
    const rings = useRings();
    return onPhone ? rings.filter((ring) => ring.huddleId !== onPhone) : rings;
}

export function RingCard() {
    const ring = firstOf(useShownRings());
    const isInCall = useCall() !== null;
    useAnsweredOnPhone(isInCall);
    const notices = useNotices();
    // As its notification: not for who turned the ringing off.
    const silent = !!notices && (notices.off || !notices.ring);
    const buzzes = !silent && ring?.state === "ringing" && !ring.quiet && !isInCall;
    useEffect(() => {
        if (!buzzes) return;
        Vibration.vibrate(BUZZ, true);
        return () => Vibration.cancel();
    }, [buzzes, ring?.huddleId]);
    return ring ? (
        <Over>
            <Card key={ring.huddleId} ring={ring} />
        </Over>
    ) : null;
}

/** On iOS a sheet is over the app's own views, and a call must be over the sheet. */
const Over = ({ children }: { children: ReactNode }) =>
    Platform.OS === "ios" ? <FullWindowOverlay>{children}</FullWindowOverlay> : children;

/** Two buttons as wide as each other, each on its own line when their words need it. */
const HALF = { flexGrow: 1, flexBasis: "45%" } as const;

function Card({ ring }: { ring: Ring }) {
    const all = useMessages();
    const t = all.huddle;
    const insets = useSafeAreaInsets();
    const chat = useChat(ring.channelId);
    const name = nameOf(ring.callerId) ?? t.people.someone;
    const rings = ring.state === "ringing";
    const into = !ring.direct && typeof chat?.title === "string" ? chat.title : "";
    const what = !rings
        ? ring.live
            ? t.ring.running
            : t.ring.missed
        : into
          ? format(t.ring.isCallingInto, { chat: into })
          : t.ring.isCalling;
    const said = rings ? format(t.ring.calling, { name }) : `${t.ring.missed}, ${name}`;
    useEffect(() => announce(said), [said]);
    const away = () => openHuddles()?.dismiss(ring.huddleId);
    const answer = () => {
        // A call that is over is put away. One that runs goes by itself once it is joined.
        if (!ring.live) away();
        goToHuddle(ring.channelId, { join: ring.live });
    };
    return (
        <View
            pointerEvents="box-none"
            style={{
                position: "absolute",
                top: insets.top + spacing.sm,
                start: spacing.sm,
                end: spacing.sm,
            }}
        >
            <Animated.View
                entering={COMES}
                style={{
                    gap: spacing.md,
                    padding: spacing.md,
                    borderRadius: radius.group,
                    borderCurve: "continuous",
                    backgroundColor: colors.raised,
                    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.28)",
                }}
            >
                <View
                    accessible
                    style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
                >
                    <Avatar name={name} userId={ring.callerId} size={48} onSheet />
                    <View style={{ flex: 1 }}>
                        <ThemedText variant="headline" numberOfLines={2}>
                            {name}
                        </ThemedText>
                        <ThemedText variant="secondary">{what}</ThemedText>
                    </View>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                    <Button
                        onSheet
                        title={rings ? t.ring.notNow : t.ring.close}
                        onPress={away}
                        style={HALF}
                    />
                    <Button
                        variant="primary"
                        icon={
                            <SymbolView name="phone.fill" tintColor={colors.onAccent} size={16} />
                        }
                        title={ring.live ? t.ring.join : t.ring.callBack}
                        onPress={answer}
                        style={HALF}
                    />
                </View>
            </Animated.View>
        </View>
    );
}
