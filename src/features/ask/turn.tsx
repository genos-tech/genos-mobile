import * as Clipboard from "expo-clipboard";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode, useEffect, useMemo, useState } from "react";
import { type LayoutChangeEvent, Pressable, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { MessageBody } from "@/features/chat/message-body";
import { openTarget } from "@/features/links/open-target";
import { type Messages, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { type ColorName, colors, MIN_TOUCH, radius, spacing } from "@/theme";
import type { Ask, AskTurn } from "@shared/ask";
import {
    type AskSource,
    byKey,
    cite,
    citedSources,
    SOURCE_SCHEME,
    sourceTarget,
    wordsOf,
} from "@shared/ask-sources";
import { format } from "@shared/format";
import { readMarkdown } from "@shared/markdown";

import { sourceName, Sources } from "./sources";
import { Steps } from "./steps";

/** Longer than it takes to read one word. */
const COPIED_MS = 2_000;
/** Text comes several times a second. After this long without any, something is said about it. */
const PAUSE_MS = 1_500;

/** One question and what became of it. */
export const Turn = memo(function Turn({
    turn,
    ask,
    sessionId,
    last,
    offline,
    onLayout,
}: {
    turn: AskTurn;
    ask: Ask | null;
    sessionId: string | null;
    /** Only the last question can be asked again or decided. */
    last: boolean;
    offline: boolean;
    onLayout?: (event: LayoutChangeEvent) => void;
}) {
    const t = useMessages().ask;
    const { width } = useWindowDimensions();
    const { question, answer, sources, state } = turn;
    const running = state === "running";
    const cited = useMemo(
        () => (running ? [] : citedSources(answer, sources)),
        [running, answer, sources]
    );
    return (
        <View onLayout={onLayout} style={{ gap: spacing.md }}>
            <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={format(t.question, { text: question })}
                style={{
                    alignSelf: "flex-end",
                    // Whole points: with a part of one, a line that just fits is measured as two.
                    maxWidth: Math.floor((width - 2 * spacing.md) * 0.86),
                    paddingHorizontal: spacing.md,
                    paddingVertical: 10,
                    borderRadius: radius.group,
                    borderCurve: "continuous",
                    backgroundColor: colors.fill,
                }}
            >
                <ThemedText style={{ writingDirection: "auto" }}>{question}</ThemedText>
            </View>
            {answer ? <Answer answer={answer} sources={sources} growing={running} /> : null}
            {running ? <Working turn={turn} /> : null}
            {!running && answer ? <Copy answer={answer} sources={sources} /> : null}
            <Sources sources={cited} />
            {state === "waiting" && last ? (
                <Waiting ask={ask} sessionId={sessionId} offline={offline} />
            ) : null}
            <Ending turn={turn} ask={last ? ask : null} offline={offline} />
        </View>
    );
});

/** What Genos does now. */
function Working({ turn }: { turn: AskTurn }) {
    const { answer, steps, decision, card } = turn;
    // Text that stops coming: Genos thinks. Right after a yes or no it always does.
    const [paused, setPaused] = useState(decision ? answer : null);
    useEffect(() => {
        const timer = setTimeout(() => setPaused(answer), PAUSE_MS);
        return () => clearTimeout(timer);
    }, [answer]);
    // The server names the tool also after a no, to say that it did not run.
    const shown = decision === "reject" ? steps.filter(({ tool }) => tool !== card?.tool) : steps;
    return <Steps steps={shown} writing={answer !== ""} thinking={paused === answer} />;
}

/** The whole width: an answer has lists, tables and code, which a bubble makes narrow. */
function Answer({
    answer,
    sources,
    growing,
}: {
    answer: string;
    sources: AskSource[];
    growing: boolean;
}) {
    const t = useMessages().ask;
    const blocks = useMemo(() => {
        const known = byKey(sources);
        const text = cite(answer, known, (source) => sourceName(source, t.source));
        return readMarkdown(text, {
            growing,
            link(href) {
                if (!href.startsWith(SOURCE_SCHEME)) return null;
                const source = known.get(href.slice(SOURCE_SCHEME.length));
                const target = source && sourceTarget(source);
                return target ? { target } : null;
            },
        });
    }, [answer, sources, growing, t]);
    return (
        <View>
            <MessageBody blocks={blocks} gap={12} />
        </View>
    );
}

function Copy({ answer, sources }: { answer: string; sources: AskSource[] }) {
    const t = useMessages().ask;
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), COPIED_MS);
        return () => clearTimeout(timer);
    }, [copied]);
    const copy = async () => {
        const name = (source: AskSource) => sourceName(source, t.source);
        await Clipboard.setStringAsync(wordsOf(answer, byKey(sources), name));
        haptics.success();
        announce(t.copied);
        setCopied(true);
    };
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? t.copied : t.copy}
            onPress={() => void copy()}
            style={({ pressed }) => ({
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: MIN_TOUCH,
                minWidth: MIN_TOUCH,
                // The symbol is in line with the text, and the room to touch goes around it.
                marginVertical: -spacing.sm,
                opacity: pressed ? 0.5 : 1,
            })}
        >
            <SymbolView
                name={copied ? "checkmark" : "doc.on.doc"}
                tintColor={copied ? colors.ok : colors.textSecondary}
                size={19}
            />
            {copied ? <ThemedText variant="footnote">{t.copied}</ThemedText> : null}
        </Pressable>
    );
}

type End = {
    icon: SymbolViewProps["name"];
    color?: ColorName;
    text: string;
    /** What the button under it says and does. */
    then?: "again" | "retry" | "startNew";
};

function endOf({ state, failure, answer, decision }: AskTurn, t: Messages["ask"]): End | null {
    const wrong = { icon: "exclamationmark.circle", color: "danger" } as const;
    const quiet = { icon: "info.circle" } as const;
    switch (state) {
        case "running":
        case "waiting":
            return null;
        case "done":
            return answer ? null : { ...quiet, text: t.end.none, then: "again" };
        case "stopped":
            return { icon: "stop.circle", text: t.end.stopped, then: "again" };
        case "lost":
            // Asking again could make the same change twice.
            return decision === "approve"
                ? { icon: "wifi.slash", text: t.end.lostChange }
                : { icon: "wifi.slash", text: t.end.lost, then: "retry" };
        case "expired":
            return { ...quiet, text: t.end.expired, then: "again" };
        case "undecided":
            return { ...quiet, text: t.end.undecided, then: "again" };
        case "settled":
            return { ...quiet, text: t.end.settled };
        case "refused":
            return { ...wrong, text: t.end.refused, then: "retry" };
        case "failed":
            switch (failure) {
                case "limit":
                    return { ...quiet, text: t.end.limit };
                case "tooLong":
                    return { ...quiet, text: t.end.tooLong, then: "startNew" };
                case "narrower":
                case "declined":
                    return { ...quiet, text: t.end[failure] };
                default:
                    return { ...wrong, text: t.end.failed, then: "retry" };
            }
    }
}

/** Why an answer has no end, and what can be done about it. */
function Ending({ turn, ask, offline }: { turn: AskTurn; ask: Ask | null; offline: boolean }) {
    const t = useMessages().ask;
    const end = endOf(turn, t);
    if (!end) return null;
    const { icon, color = "textSecondary", text, then } = end;
    return (
        <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
                <SymbolView name={icon} tintColor={colors[color]} size={20} />
                <ThemedText variant="secondary" style={{ flex: 1 }}>
                    {text}
                </ThemedText>
            </View>
            {then && ask ? (
                <Button
                    small
                    title={t[then]}
                    disabled={offline && then !== "startNew"}
                    onPress={then === "startNew" ? ask.startNew : ask.again}
                    style={{ alignSelf: "flex-start" }}
                />
            ) : null}
        </View>
    );
}

/** A change that needs a yes. It is looked at and allowed on the web; a no can be said here. */
function Waiting({
    ask,
    sessionId,
    offline,
}: {
    ask: Ask | null;
    sessionId: string | null;
    offline: boolean;
}) {
    const t = useMessages().ask;
    return (
        <Card title={t.change.title} body={t.change.body}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                <Button
                    small
                    variant="primary"
                    title={t.change.web}
                    onPress={() =>
                        openTarget({
                            // The web opens the conversation with this change.
                            web: sessionId
                                ? `/workspace/genos?session=${encodeURIComponent(sessionId)}`
                                : "/workspace/genos",
                        })
                    }
                />
                <Button
                    small
                    variant="neutral"
                    title={t.change.no}
                    disabled={offline}
                    onPress={() => void ask?.decide("reject")}
                    style={{ backgroundColor: colors.fill2 }}
                />
            </View>
        </Card>
    );
}

/** Something the person has to look at before the conversation goes on. */
export function Card({
    title,
    body,
    children,
}: {
    title: string;
    body: string;
    children?: ReactNode;
}) {
    return (
        <View
            style={{
                gap: spacing.sm,
                padding: spacing.md,
                borderRadius: radius.group,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <ThemedText variant="headline" accessibilityRole="header">
                {title}
            </ThemedText>
            <ThemedText variant="secondary" style={{ marginBottom: children ? spacing.xs : 0 }}>
                {body}
            </ThemedText>
            {children}
        </View>
    );
}

/** What a screen reader is told when the answer has come to its end. Nothing for a stop. */
export function spokenEnd(turn: AskTurn, t: Messages["ask"]): string | null {
    if (turn.state === "waiting") return t.change.title;
    if (turn.state === "stopped") return null;
    return endOf(turn, t)?.text ?? t.ready;
}
