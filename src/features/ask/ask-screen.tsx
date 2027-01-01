/**
 * Ask Genos. The conversation goes on while the person is somewhere else in the app. Nothing is
 * asked before they send it.
 */
import { router, Stack } from "expo-router";
import { useEffect, useRef } from "react";
import { Alert, ScrollView, View } from "react-native";

import { Button } from "@/components/button";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { EmptyPlace, Message, MessageView } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ListWithField } from "@/features/chat/conversation";
import { useIsOffline } from "@/features/chats/use-chats";
import { retryData } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useSize } from "@/platform/size";
import { spacing } from "@/theme";
import type { Ask, AskOpening } from "@shared/ask";
import { format } from "@shared/format";

import { AskField } from "./ask-field";
import { Consent } from "./consent";
import { FirstQuestion } from "./first-question";
import { Card } from "./card";
import { leave } from "./leave";
import { spokenEnd, Turn } from "./turn";
import { useAsk } from "./use-ask";
import { useFollow } from "./use-follow";

export function AskScreen({
    onReady,
    session,
}: {
    onReady?: () => void;
    /** The conversation that a link or a notification is about. */
    session?: string;
}) {
    const messages = useMessages();
    const t = messages.ask;
    const { ask, state, broken } = useAsk();
    const { turns, draft, problem, sessionId, opening, about, pinned } = state;
    const offline = useIsOffline();
    const last = turns.at(-1);
    const running = last?.state === "running";
    const follow = useFollow(last?.id, [last?.decision, problem].join());
    const size = useSize(follow.onSize, follow.list);

    const ready = ask !== null;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const latest = useRef({ state, messages });
    useEffect(() => {
        latest.current = { state, messages };
    });
    /** A conversation whose answer still seems to arrive here, although the server has it. */
    const awaited = useRef<string>(undefined);
    useEffect(() => {
        if (!ask || !session) return;
        // Taken once: the person may go to another conversation here.
        router.setParams({ session: undefined });
        const now = latest.current;
        const isHere = now.state.sessionId === session;
        // Loading it would stop that answer. What it says may also be from before a later question.
        if (isHere && now.state.turns.at(-1)?.state === "running") awaited.current = session;
        else leave(now.state, now.messages, () => void ask.open(session, null));
    }, [ask, session]);
    const lastState = last?.state;
    useEffect(() => {
        if (!awaited.current || lastState === "running") return;
        const id = awaited.current;
        awaited.current = undefined;
        // The connection ended while the app was away: iOS does that.
        if (lastState === "lost" && sessionId === id) void ask?.open(id, null);
    }, [ask, lastState, sessionId]);

    // Said once for each answer that arrives while the screen is open.
    const before = useRef(last);
    useEffect(() => {
        const was = before.current;
        before.current = last;
        if (!last || was?.state === last.state) return;
        if (last.state === "running") announce(t.answering);
        else if (was?.id === last.id && was.state === "running") {
            const said = spokenEnd(last, t);
            if (said) announce(said);
        }
    }, [last, t]);
    const asking = problem === "consent";
    const refused = problem && problem !== "consent" ? t.problem[problem] : null;
    useEffect(() => {
        if (refused) announce(`${refused.title}. ${refused.body}`);
    }, [refused]);
    const pin = () => {
        if (!sessionId) return;
        haptics.selection();
        void ask?.pin(sessionId, !pinned).then((saved) => saved || Alert.alert(t.pin.failed));
    };

    if (broken) {
        return (
            <MessageView icon="exclamationmark.circle" title={t.broken.title} body={t.broken.body}>
                <Button title={messages.error.retry} onPress={retryData} />
            </MessageView>
        );
    }
    return (
        <>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    icon="clock"
                    accessibilityLabel={t.earlier.open}
                    onPress={() => router.push("/earlier-questions")}
                />
                {sessionId && last ? (
                    <Stack.Toolbar.Button
                        icon={pinned ? "pin.fill" : "pin"}
                        accessibilityLabel={pinned ? t.pin.unpin : t.pin.pin}
                        onPress={pin}
                    />
                ) : null}
                {last || opening ? (
                    <Stack.Toolbar.Button
                        icon="square.and.pencil"
                        accessibilityLabel={t.startNew}
                        onPress={() => leave(state, messages, () => ask?.startNew())}
                    />
                ) : null}
            </Stack.Toolbar>
            <ListWithField
                ground="background"
                top={
                    offline ? (
                        <View
                            style={{
                                alignItems: "center",
                                paddingVertical: spacing.sm,
                                paddingHorizontal: spacing.md,
                            }}
                        >
                            <Pill icon="wifi.slash" text={t.offline} />
                        </View>
                    ) : null
                }
                field={
                    <AskField
                        ask={ask}
                        text={draft}
                        running={running}
                        offline={offline}
                        first={!last}
                        opening={opening?.status === "loading"}
                        about={about}
                    />
                }
            >
                {(covered) => (
                    <ScrollView
                        {...size}
                        testID="ask"
                        onContentSizeChange={follow.onContent}
                        onScroll={follow.onScroll}
                        onTouchStart={follow.onTouch}
                        scrollEventThrottle={100}
                        keyboardDismissMode="interactive"
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingBottom: covered + spacing.sm }}
                        scrollIndicatorInsets={{ bottom: covered }}
                    >
                        {opening ? (
                            <Opening opening={opening} ask={ask} />
                        ) : last ? (
                            <View
                                style={{
                                    padding: spacing.md,
                                    // More than inside one question and its answer.
                                    gap: spacing.xl,
                                }}
                            >
                                {turns.map((turn) => (
                                    <Turn
                                        key={turn.id}
                                        turn={turn}
                                        ask={ask}
                                        sessionId={sessionId}
                                        last={turn === last}
                                        offline={offline}
                                        onLayout={turn === last ? follow.onLast : undefined}
                                    />
                                ))}
                            </View>
                        ) : refused || asking ? null : (
                            <FirstQuestion
                                about={about}
                                typed={draft}
                                onIdea={(question) => ask?.write(question)}
                            />
                        )}
                        {asking && ask ? (
                            <View
                                style={{
                                    paddingHorizontal: spacing.md,
                                    paddingTop: last ? 0 : spacing.md,
                                }}
                            >
                                <Consent ask={ask} />
                            </View>
                        ) : null}
                        {refused ? (
                            <View
                                style={{
                                    paddingHorizontal: spacing.md,
                                    paddingTop: last ? 0 : spacing.md,
                                }}
                            >
                                <Card
                                    title={refused.title}
                                    body={
                                        draft.trim()
                                            ? format(t.problem.kept, { why: refused.body })
                                            : refused.body
                                    }
                                />
                            </View>
                        ) : null}
                    </ScrollView>
                )}
            </ListWithField>
        </>
    );
}

const ICONS = {
    failed: "exclamationmark.circle",
    gone: "questionmark.circle",
    unanswered: "clock",
} as const;

/** An earlier conversation that is on its way, or that has nothing to show. */
function Opening({ opening, ask }: { opening: AskOpening; ask: Ask | null }) {
    const messages = useMessages();
    const t = messages.ask.opening;
    const { id, status } = opening;
    if (status === "loading") {
        return (
            <EmptyPlace>
                <View
                    accessible
                    accessibilityLabel={messages.loading}
                    accessibilityState={{ busy: true }}
                    style={{ flex: 1, justifyContent: "center" }}
                >
                    <BreathingMark />
                </View>
            </EmptyPlace>
        );
    }
    return (
        <EmptyPlace>
            <Message icon={ICONS[status]} {...t[status]}>
                {status === "gone" ? null : (
                    <Button
                        title={status === "failed" ? messages.error.retry : t.look}
                        onPress={() => void ask?.open(id)}
                    />
                )}
            </Message>
        </EmptyPlace>
    );
}
