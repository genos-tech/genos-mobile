/**
 * The window before a huddle: how one will be seen and heard. Nothing is sent, and nobody is
 * called, until its button is pressed.
 */
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useChat } from "@/features/chats/use-chats";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { phoneBackground } from "@/platform/background";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, radius, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { format } from "@shared/format";
import { DeviceFailed, type Trouble } from "@shared/huddle-call";
import { HuddleRefused } from "@shared/huddles";

import { BackgroundRow } from "./background-row";
import {
    loadedMedia,
    loadMedia,
    openCall,
    type Picture,
    useCall,
    useLiveHuddle,
    wantsBefore,
} from "./huddle";
import { huddlePrefs } from "./prefs";
import { ROUND, RoundButton } from "./round-button";

/** So long a way straight in waits for the chats. Then the window comes. */
const CHAT_MS = 3000;

export function StartScreen({
    channelId,
    join,
    onReady,
}: {
    channelId: string;
    join: boolean;
    onReady?: () => void;
}) {
    const messages = useMessages();
    const t = messages.huddle;
    const router = useRouter();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const chat = useChat(channelId);
    const live = useLiveHuddle(channelId);
    const call = useCall();
    const [wants, setWants] = useState(wantsBefore);
    const [problem, setProblem] = useState<string | null>(null);
    /** Straight in, as the person's settings say. A no brings the window, with what to do. */
    const [straight, setStraight] = useState(
        () =>
            join &&
            !huddlePrefs().checkOnJoin &&
            // The window says what one leaves.
            (!call || call.channelId === channelId || call.phase === "moved")
    );
    const [starting, setStarting] = useState(straight);
    const camera = useCamera(wants.camera && !starting && !straight);
    const title = chat && account ? chatName(chat, account.userId, messages.chats.row) : "";
    const joins = join || !!live;
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        onReady?.();
        return () => {
            here.current = false;
        };
    }, [onReady]);

    const start = () => {
        if (starting) return;
        setStarting(true);
        setProblem(null);
        void enter();
    };
    /** In this window, also for who was on the way straight in. */
    const stay = () => {
        setStarting(false);
        setStraight(false);
    };
    const enter = async () => {
        const huddle = openCall();
        if (!huddle) return stay();
        try {
            const entered = await huddle.enter(channelId, title, wants, { onlyJoin: join });
            // Closed meanwhile: the person changed their mind.
            if (!here.current) return void (entered && huddle.leave());
            // A call screen that is open already (this one came over it) is gone back to.
            if (entered) router.dismissTo("/call");
            else stay();
        } catch (error) {
            if (!here.current) return;
            const code = error instanceof HuddleRefused ? error.code : "failed";
            haptics.error();
            stay();
            setProblem(t.refused[code]);
            announce(t.refused[code]);
        }
    };
    useTestPress("huddle-start", start);
    // The call needs the chat's name. After a tap on a notification the chats are still being read.
    const known = !!chat;
    const goStraight = useEffectEvent(() => {
        if (straight) void enter();
    });
    const giveUp = useEffectEvent(() => {
        if (straight) stay();
    });
    useEffect(() => {
        if (known) return goStraight();
        const late = setTimeout(() => giveUp(), CHAT_MS);
        return () => clearTimeout(late);
    }, [known]);

    const trouble = camera.trouble && t.problems.camera[camera.trouble];
    const Video = loadedMedia()?.HuddleVideo;
    if (straight) {
        return (
            <View style={{ gap: spacing.md, padding: spacing.lg, alignItems: "center" }}>
                <ThemedText variant="headline" style={{ textAlign: "center" }}>
                    {title}
                </ThemedText>
                <ActivityIndicator color={colors.textSecondary} />
                <ThemedText variant="secondary" accessibilityLiveRegion="polite">
                    {t.preview.joining}
                </ThemedText>
                <Button variant="link" title={t.preview.cancel} onPress={() => router.back()} />
            </View>
        );
    }
    return (
        <ScrollView
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: spacing.lg,
                paddingHorizontal: spacing.md,
                // The sheet itself stays clear of the home indicator.
                paddingBottom: spacing.sm,
            }}
        >
            <View style={{ gap: spacing.xs, alignItems: "center" }}>
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    style={{ textAlign: "center" }}
                >
                    {joins ? t.preview.joinTitle : t.preview.startTitle}
                </ThemedText>
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {title}
                </ThemedText>
            </View>
            <View
                style={{
                    minHeight: 240,
                    padding: spacing.md,
                    gap: spacing.sm,
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    borderRadius: radius.group,
                    borderCurve: "continuous",
                    backgroundColor: colors.sheetFill,
                }}
            >
                {camera.picture && Video ? (
                    <View
                        accessible
                        accessibilityLabel={t.people.you}
                        style={{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0 }}
                    >
                        <Video picture={camera.picture} />
                    </View>
                ) : camera.opening ? (
                    <ActivityIndicator accessibilityLabel={messages.loading} />
                ) : (
                    <>
                        <Avatar
                            name={account?.name ?? ""}
                            userId={account?.userId}
                            size={96}
                            onSheet
                        />
                        <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                            {trouble || t.preview.cameraOff}
                        </ThemedText>
                        {camera.trouble === "blocked" ? (
                            <Button
                                variant="link"
                                title={t.messages.settings}
                                onPress={() => void Linking.openSettings()}
                            />
                        ) : null}
                    </>
                )}
            </View>
            <View style={{ flexDirection: "row", justifyContent: "center", gap: spacing.lg }}>
                <RoundButton
                    icon={wants.microphone ? "mic.fill" : "mic.slash.fill"}
                    on={wants.microphone}
                    label={wants.microphone ? t.controls.mute : t.controls.unmute}
                    word={t.words.mic}
                    width={ROUND + spacing.lg}
                    disabled={starting}
                    onPress={() => setWants({ ...wants, microphone: !wants.microphone })}
                />
                <RoundButton
                    icon={wants.camera ? "video.fill" : "video.slash.fill"}
                    on={wants.camera}
                    label={wants.camera ? t.controls.cameraOff : t.controls.cameraOn}
                    word={t.words.camera}
                    width={ROUND + spacing.lg}
                    disabled={starting}
                    onPress={() => setWants({ ...wants, camera: !wants.camera })}
                />
            </View>
            {wants.camera && phoneBackground.built ? (
                <View style={{ marginHorizontal: -spacing.md }}>
                    <BackgroundRow place={{ first: true, last: true }} />
                </View>
            ) : null}
            {wants.microphone ? null : (
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {t.preview.micOff}
                </ThemedText>
            )}
            {call && call.channelId !== channelId && call.phase !== "moved" ? (
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {format(t.preview.leaves, { chat: call.chatName })}
                </ThemedText>
            ) : null}
            {problem ? (
                <View style={{ flexDirection: "row", gap: spacing.sm, justifyContent: "center" }}>
                    <SymbolView
                        name="exclamationmark.circle.fill"
                        tintColor={colors.danger}
                        size={20}
                    />
                    <ThemedText variant="callout" style={{ flexShrink: 1 }}>
                        {problem}
                    </ThemedText>
                </View>
            ) : null}
            <Button
                variant="primary"
                title={joins ? t.preview.join : t.preview.start}
                busy={starting}
                onPress={start}
            />
            <Button variant="link" title={t.preview.cancel} onPress={() => router.back()} />
        </ScrollView>
    );
}

/** One's own camera while `on`. It is let go before the call takes it. */
function useCamera(on: boolean) {
    const [state, setState] = useState<{ picture: Picture | null; trouble: Trouble | null }>({
        picture: null,
        trouble: null,
    });
    useEffect(() => {
        if (!on) return;
        let over = false;
        let stop = () => {};
        loadMedia()
            .then((media) => media.openCamera(huddlePrefs()))
            .then(
                (opened) => {
                    if (over) return opened.stop();
                    stop = opened.stop;
                    setState({ picture: opened.picture, trouble: null });
                },
                (error: unknown) => {
                    const trouble = error instanceof DeviceFailed ? error.trouble : "other";
                    if (!over) setState({ picture: null, trouble });
                }
            );
        return () => {
            over = true;
            stop();
            setState({ picture: null, trouble: null });
        };
    }, [on]);
    return { ...state, opening: on && !state.picture && !state.trouble };
}
