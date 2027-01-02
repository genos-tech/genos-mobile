/** A report of a schedule, or an old digest, read here from the inbox's copy, also offline. */
import { Stack } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { EmptyPlace, Message } from "@/components/message-view";
import { Heading } from "@/components/heading";
import { CardRow, type Place, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { MessageBody } from "@/features/chat/message-body";
import { openAddress } from "@/features/links/open-address";
import { openTarget } from "@/features/links/open-target";
import { TidyAnswers } from "@/features/tidy/answers";
import { useTidy, useTidyState } from "@/features/tidy/use-tidy";
import { STATUS, StatusIcon } from "@/features/tasks/status";
import { noonOf } from "@/features/capture/use-capture";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { format } from "@shared/format";
import { readMarkdown } from "@shared/markdown";
import { linkOf, type ReportLine, type ReportLink, reportOf } from "@shared/report";
import type { Item } from "@shared/inbox-server";
import { type Tidy, type TidyEntry, tidyKey } from "@shared/tidy";

import { useInbox } from "./use-inbox";

const open = (link: ReportLink) => ("url" in link ? openAddress(link.url) : openTarget(link));

export function ReportScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const { state } = useInbox();
    const found = state?.activities.find((one) => one.entry.key === id)?.entry;
    // An old one leaves the inbox once it is seen: what is being read stays.
    const [kept, setKept] = useState<Item | null>(null);
    if (found?.kind === "item" && found !== kept) setKept(found);
    const report = useMemo(() => (kept ? reportOf(kept) : null), [kept]);
    const blocks = useMemo(
        () =>
            report?.markdown
                ? readMarkdown(report.markdown, {
                      // Only what a line of a report may lead to.
                      opens: (href) => linkOf(href) !== null,
                      link(href) {
                          const link = linkOf(href);
                          if (!link) return null;
                          return "url" in link ? { href: link.url } : { target: link };
                      },
                  })
                : [],
        [report]
    );
    const tidy = useTidy();
    const tidyState = useTidyState(
        tidy,
        !!report?.sections.some((section) => section.lines.some((line) => line.tidy)),
        state?.asOf
    );
    // How far the person has come. The summary is the server's and counts what there was: its own
    // first number is the total, as a report lists only some lines of a large one.
    const answered = (report?.sections ?? [])
        .flatMap((section) => section.lines)
        .filter((line) => line.tidy && tidyState?.entries[tidyKey(line.tidy)]?.phase === "done");
    const total = Number(report?.summary.match(/\d+/)?.[0]);
    const left = answered.length && total ? total - answered.length : null;
    const ready = !!report || state?.status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const name = report?.kind === "digest" ? t.inbox.words.digest : t.inbox.words.report;
    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ paddingBottom: spacing.xl }}
        >
            <Stack.Screen options={{ title: name }} />
            {report && kept ? (
                <>
                    <View style={{ gap: spacing.xs, paddingHorizontal: spacing.md }}>
                        <ThemedText
                            variant="title"
                            accessibilityRole="header"
                            style={{ marginTop: spacing.sm }}
                        >
                            {report.title || name}
                        </ThemedText>
                        <ThemedText variant="footnote">{times.moment(kept.at, now)}</ThemedText>
                        {report.summary ? (
                            <ThemedText variant="body" selectable>
                                {report.summary}
                            </ThemedText>
                        ) : null}
                        {left !== null ? (
                            <ThemedText variant="headline" accessibilityLiveRegion="polite">
                                {left > 0
                                    ? format(t.inbox.read.tidyLeft, { count: left })
                                    : t.inbox.read.allTidy}
                            </ThemedText>
                        ) : null}
                    </View>
                    {blocks.length ? (
                        <View style={{ padding: spacing.md }}>
                            <MessageBody blocks={blocks} gap={12} selectable />
                        </View>
                    ) : null}
                    {report.sections.map((section, at) => (
                        <View key={at}>
                            <Heading
                                text={[section.emoji, section.heading].filter(Boolean).join(" ")}
                                count=""
                            />
                            {/* A card row has its own margin. */}
                            <View>
                                {section.lines.map((line, index) => (
                                    <LineRow
                                        key={index}
                                        line={line}
                                        now={now}
                                        times={times}
                                        tidy={tidy}
                                        on={!!tidyState?.on}
                                        entry={
                                            line.tidy
                                                ? tidyState?.entries[tidyKey(line.tidy)]
                                                : undefined
                                        }
                                        {...placeOf(index, section.lines.length)}
                                    />
                                ))}
                            </View>
                        </View>
                    ))}
                </>
            ) : state?.status === "ready" ? (
                <EmptyPlace>
                    <Message
                        icon="doc.text.magnifyingglass"
                        title={t.inbox.read.gone}
                        body={t.inbox.read.goneBody}
                    />
                </EmptyPlace>
            ) : null}
        </ScrollView>
    );
}

const ICON = 20;

function LineRow({
    line: { text, task, link, tidy: answered },
    times,
    now,
    tidy,
    on,
    entry,
    ...place
}: Place & {
    line: ReportLine;
    times: ReturnType<typeof useTimes>;
    now: number;
    tidy: Tidy | null;
    /** The server offers the answers. A kept result and its Undo show without it. */
    on: boolean;
    entry: TidyEntry | undefined;
}) {
    const t = useMessages();
    const due = task?.due
        ? format(t.inbox.question.due, { day: times.coming(noonOf(task.due), now, "inside") })
        : "";
    const facts = task ? [task.displayId, task.late ? t.inbox.read.late : "", due] : [];
    // A status that was just set here is on the row at once.
    const set = entry?.done?.kind === "status" && entry.phase === "done" ? entry.done.to : null;
    const status = set ?? task?.status;
    const said = task ? [task.title, status, ...facts, task.detail] : [text];
    const label = said.filter(Boolean).join(". ");
    const words = (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                minHeight: MIN_TOUCH,
                paddingVertical: 10,
            }}
        >
            {status && STATUS[status] ? <StatusIcon status={status} size={ICON} /> : null}
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText variant="body">{task ? task.title : text}</ThemedText>
                {facts.some(Boolean) ? (
                    <ThemedText
                        variant="footnote"
                        style={task?.late ? { color: colors.danger } : undefined}
                    >
                        {facts.filter(Boolean).join(" · ")}
                    </ThemedText>
                ) : null}
                {task?.detail ? <ThemedText variant="footnote">{task.detail}</ThemedText> : null}
            </View>
            {link ? (
                <LineSymbol name="chevron.forward" size={13} tintColor={colors.textTertiary} />
            ) : null}
        </View>
    );
    const indent = task ? ICON + spacing.sm : 0;
    if (!answered || !tidy || (!on && !entry)) {
        return (
            <CardRow
                {...place}
                indent={indent}
                label={label}
                onPress={link ? () => open(link) : undefined}
            >
                {words}
            </CardRow>
        );
    }
    // With buttons under it, the line and each answer are reached one by one.
    return (
        <CardRow {...place} indent={indent} apart>
            <Pressable
                accessibilityRole={link ? "button" : undefined}
                accessibilityLabel={label}
                disabled={!link}
                onPress={link ? () => open(link) : undefined}
            >
                {words}
            </Pressable>
            <View style={{ marginStart: indent }}>
                <TidyAnswers line={answered} tidy={tidy} on={on} entry={entry} />
            </View>
        </CardRow>
    );
}
