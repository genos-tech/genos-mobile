/**
 * The window before a huddle: how one will be seen and heard. Nothing is sent, and nobody is
 * called, until its button is pressed.
 */
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useChat } from "@/features/chats/use-chats";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, radius, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { format } from "@shared/format";
import { DeviceFailed, type Trouble } from "@shared/huddle-call";
import { HuddleRefused } from "@shared/huddles";

import {
    keepWants,
    loadedMedia,
    loadMedia,
    openCall,
    type Picture,
    useCall,
    useLiveHuddle,
    wantsBefore,
} from "./huddle";
import { RoundButton } from "./round-button";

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
    const insets = useSafeAreaInsets();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const chat = useChat(channelId);
    const live = useLiveHuddle(channelId);
    const call = useCall();
    const [wants, setWants] = useState(wantsBefore);
    const [starting, setStarting] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const camera = useCamera(wants.camera && !starting);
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

    const start = async () => {
        const huddle = openCall();
        if (!huddle || starting) return;
        setStarting(true);
        setProblem(null);
        keepWants(wants);
        try {
            const entered = await huddle.enter(channelId, title, wants, { onlyJoin: join });
            // Closed meanwhile: the person changed their mind.
            if (!here.current) return void (entered && huddle.leave());
            // A call screen that is open already (this one came over it) is gone back to.
            if (entered) router.dismissTo("/call");
            else setStarting(false);
        } catch (error) {
            if (!here.current) return;
            const code = error instanceof HuddleRefused ? error.code : "failed";
            haptics.error();
            setStarting(false);
            setProblem(t.refused[code]);
            announce(t.refused[code]);
        }
    };
    useTestPress("huddle-start", () => start());

    const trouble = camera.trouble && t.problems.camera[camera.trouble];
    const Video = loadedMedia()?.HuddleVideo;
    return (
        <ScrollView
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: spacing.lg,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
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
                    disabled={starting}
                    onPress={() => setWants({ ...wants, microphone: !wants.microphone })}
                />
                <RoundButton
                    icon={wants.camera ? "video.fill" : "video.slash.fill"}
                    on={wants.camera}
                    label={wants.camera ? t.controls.cameraOff : t.controls.cameraOn}
                    disabled={starting}
                    onPress={() => setWants({ ...wants, camera: !wants.camera })}
                />
            </View>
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
                onPress={() => void start()}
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
            .then((media) => media.openCamera())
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
