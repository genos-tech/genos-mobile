/** The messages that were pinned in a chat for everyone, the newest pin first. */
import { type Href, router, Stack } from "expo-router";
import { useCallback, useEffect } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { EmptyPlace, Message as Notice } from "@/components/message-view";
import { MovingList } from "@/components/moving-list";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useIsOffline } from "@/features/chats/use-chats";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { TEST_PRESSES } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import type { Pin } from "@shared/chat-pins";
import { messageRoute } from "@shared/flags";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

import { PinnedRow } from "./pinned-row";
import { useChatProfile } from "./use-chat-profile";
import { usePin, usePins, usePinsFailed } from "./use-pins";

const keyOf = (pin: Pin) => pin.message.id;
const NONE: Pin[] = [];

export function PinnedScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const pins = usePins(id);
    const { failed, retry } = usePinsFailed(id);
    const offline = useIsOffline();
    const { answer } = useChatProfile(id);
    const archived = answer !== "gone" && !!answer?.archived;
    const pin = usePin();
    const ready = !!pins;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    const open = useCallback((message: Message) => router.push(messageRoute(message) as Href), []);
    const unpin = useCallback((message: Message) => pin(message, false), [pin]);
    const list = pins?.list ?? NONE;
    return (
        <>
            <Stack.Screen options={{ title: t.pinned.title }} />
            <MovingList
                data={list}
                keyExtractor={keyOf}
                renderItem={({ item }) => (
                    <PinnedRow
                        pin={item}
                        times={times}
                        now={now}
                        fixed={archived}
                        onOpen={open}
                        onUnpin={unpin}
                        testPress={TEST_PRESSES && item === list[1] ? "pinned-swipe" : undefined}
                    />
                )}
                contentInsetAdjustmentBehavior="automatic"
                style={{ backgroundColor: colors.background }}
                ListHeaderComponent={
                    ready && (failed || offline) ? (
                        <View style={{ alignItems: "center", padding: spacing.sm }}>
                            <Pill icon="wifi.slash" text={t.project.old} />
                        </View>
                    ) : undefined
                }
                ListFooterComponent={
                    pins?.hidden ? (
                        <ThemedText
                            variant="footnote"
                            style={{ padding: spacing.md, textAlign: "center" }}
                        >
                            {format(t.pinned.hidden, { count: pins.hidden })}
                        </ThemedText>
                    ) : undefined
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {ready ? (
                            <Notice
                                icon="pin"
                                title={t.pinned.empty.title}
                                body={t.pinned.empty.body}
                            />
                        ) : failed ? (
                            <Notice
                                icon="exclamationmark.circle"
                                title={t.pinned.failed}
                                body={t.chat.target.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Notice>
                        ) : (
                            <ListSkeleton screen />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}
