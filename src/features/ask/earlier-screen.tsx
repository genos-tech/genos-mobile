/** Earlier questions to Genos, also those asked on the web. A tap goes on with that conversation. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, SectionList, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { LineSymbol } from "@/components/line-symbol";
import { Bone } from "@/components/loading/bone";
import { EmptyPlace, Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { retryData } from "@/features/data/data";
import { EmojiText } from "@/features/emoji/emoji-text";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { colors, spacing, useLargeText } from "@/theme";
import type { Ask, AskSession } from "@shared/ask";
import { format } from "@shared/format";

import { leave } from "./leave";
import { useAsk } from "./use-ask";

/** Typing pauses this long before the server is asked. */
const PAUSE_MS = 300;

type Group = "pinned" | "today" | "yesterday" | "before";
const GROUPS: Group[] = ["pinned", "today", "yesterday", "before"];

export function groupOf({ pinned, at }: AskSession, now: number): Group {
    if (pinned) return "pinned";
    const days = daysBetween(at, now);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : "before";
}

interface Found {
    words: string;
    attempt: number;
    /** Null when the server did not answer. */
    sessions: AskSession[] | null;
    now: number;
}

/** What was found last stays until the next answer is there, so the list does not blink. */
function useSessions(ask: Ask | null, words: string) {
    const [attempt, setAttempt] = useState(0);
    const [found, setFound] = useState<Found | null>(null);
    const first = useRef(true);
    useEffect(() => {
        if (!ask) return;
        let gone = false;
        const look = () => {
            first.current = false;
            const got = (sessions: AskSession[] | null) => {
                if (!gone) setFound({ words, attempt, sessions, now: Date.now() });
            };
            ask.sessions(words).then(got, () => got(null));
        };
        const timer = setTimeout(look, first.current ? 0 : PAUSE_MS);
        return () => {
            gone = true;
            clearTimeout(timer);
        };
    }, [ask, words, attempt]);
    return { found, retry: () => setAttempt(attempt + 1), again: found?.attempt !== attempt };
}

export function EarlierScreen({ onReady }: { onReady?: () => void }) {
    const messages = useMessages();
    const t = messages.ask.earlier;
    const times = useTimes();
    const router = useRouter();
    const { ask, state, broken } = useAsk();
    const [query, setQuery] = useState("");
    const { found, retry, again } = useSessions(ask, query.trim());

    const sessions = found?.sessions;
    const loaded = !!sessions;
    useEffect(() => {
        if (loaded) onReady?.();
    }, [loaded, onReady]);

    /** A second tap while the sheet goes away would close the screen behind it too. */
    const closing = useRef(false);
    const close = () => {
        if (closing.current) return;
        closing.current = true;
        router.back();
    };
    const open = (id: string, pinned: boolean) => {
        if (closing.current) return;
        // The one on the screen is only shown again: loading it would stop its answer.
        if (id === state.sessionId) return close();
        leave(state, messages, () => {
            void ask?.open(id, pinned);
            close();
        });
    };
    const groups = GROUPS.map((group) => ({
        group,
        data: (sessions ?? []).filter((one) => groupOf(one, found!.now) === group),
    })).filter(({ data }) => data.length > 0);
    const failed = broken || (found?.sessions === null && !again);

    return (
        <>
            <Stack.SearchBar
                placeholder={t.search}
                placement="stacked"
                hideWhenScrolling={false}
                autoCapitalize="none"
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                onCancelButtonPress={() => setQuery("")}
            />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button icon="xmark" accessibilityLabel={t.close} onPress={close} />
            </Stack.Toolbar>
            <SectionList
                sections={groups}
                keyExtractor={(one) => one.id}
                stickySectionHeadersEnabled={false}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ backgroundColor: colors.background }}
                renderSectionHeader={({ section }) => (
                    <Heading text={t.groups[section.group]} count={0} />
                )}
                renderItem={({ item, section }) => {
                    const at =
                        section.group === "today" || section.group === "yesterday"
                            ? times.clock(item.at)
                            : times.short(item.at, found!.now);
                    return (
                        <Row
                            question={item.question || messages.ask.source.untitled}
                            detail={format(t.detail, { at, count: item.turns })}
                            current={item.id === state.sessionId}
                            onPress={() => open(item.id, item.pinned)}
                        />
                    );
                }}
                ListEmptyComponent={
                    <EmptyPlace>
                        {failed ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.failed.title}
                                body={t.failed.body}
                            >
                                <Button
                                    title={messages.error.retry}
                                    onPress={broken ? retryData : retry}
                                />
                            </Message>
                        ) : !sessions ? (
                            <Loading label={messages.loading} />
                        ) : found?.words ? (
                            <Message title={t.noMatch} />
                        ) : (
                            <Message icon="clock" title={t.none.title} body={t.none.body} />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}

function Row({
    question,
    detail,
    current,
    onPress,
}: {
    question: string;
    detail: string;
    /** It is the conversation behind this sheet. */
    current: boolean;
    onPress: () => void;
}) {
    const large = useLargeText();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${question}. ${detail}`}
            accessibilityState={{ selected: current }}
            onPress={onPress}
            style={({ pressed }) => ({
                paddingStart: spacing.md,
                backgroundColor: pressed ? colors.fill : colors.background,
            })}
        >
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    minHeight: 60,
                    paddingVertical: 10,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <View style={{ flex: 1, gap: 2 }}>
                    <EmojiText numberOfLines={large ? 5 : 2} text={question} />
                    <ThemedText variant="footnote">{detail}</ThemedText>
                </View>
                {current ? (
                    <LineSymbol name="checkmark" tintColor={colors.accentText} size={17} />
                ) : null}
            </View>
        </Pressable>
    );
}

/** Rows without words, while the list is on its way. */
function Loading({ label }: { label: string }) {
    return (
        <View
            accessible
            accessibilityLabel={label}
            accessibilityState={{ busy: true }}
            style={{ padding: spacing.md, gap: 34 }}
        >
            {(["84%", "70%", "92%", "56%"] as const).map((width) => (
                <View key={width} style={{ gap: 10 }}>
                    <Bone width={width} height={13} />
                    <Bone width={104} height={10} />
                </View>
            ))}
        </View>
    );
}
