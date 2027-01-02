import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { answerDue, type AnswerOutcome, type ReportDetail } from "@shared/report-answers";
import type { ReportReason, Safety } from "@shared/safety";

import { useSafety, useSafetyState } from "./use-safety";

/** A list drops a row that scrolls away: what was read is kept for when it comes back. */
const read = new WeakMap<Safety, Map<string, ReportDetail>>();

const kept = (safety: Safety) => {
    const map = read.get(safety) ?? new Map<string, ReportDetail>();
    read.set(safety, map);
    return map;
};

const TITLE = {
    message: "message",
    task_comment: "comment",
    task_body_comment: "comment",
    note_comment: "comment",
    note: "note",
    person: "person",
    assistant_answer: "answer",
} as const;

type State = ReportDetail | "loading" | "gone" | "failed";

/** One report for the people who answer it: what, where, why, by when, and the answers. */
export function ReportCard({
    reportId,
    fallback,
    closed,
    chatName,
    onAnswered,
}: {
    reportId: string;
    /** What the card says until the report is read, and when it cannot be. */
    fallback: string;
    /** The Inbox says it was answered. */
    closed?: boolean;
    /** The chat's name, when the reader has that chat. */
    chatName?: (chatId: string) => string | null;
    /** Answered, here or by somebody who was first. */
    onAnswered?: () => void;
}) {
    const t = useMessages().safety.answer;
    const goneText = useMessages().safety.report.gone;
    const safety = useSafety();
    const on = useSafetyState()?.on ?? false;
    const [state, setState] = useState<State>(() => {
        const known = safety && kept(safety).get(reportId);
        return known && !(closed && !known.outcome) ? known : "loading";
    });

    // The Inbox may learn of an answer later than this card was drawn.
    const [wasClosed, setWasClosed] = useState(closed);
    if (closed !== wasClosed) {
        setWasClosed(closed);
        if (closed && typeof state !== "string" && !state.outcome) setState("loading");
    }
    /**
     * Answered or gone, and the Inbox does not know yet: by the reader, or by somebody who was
     * first.
     */
    const answered =
        !closed && (state === "gone" || (typeof state !== "string" && !!state.outcome));
    const tell = useRef(onAnswered);
    useEffect(() => {
        tell.current = onAnswered;
    }, [onAnswered]);
    useEffect(() => {
        if (answered) tell.current?.();
    }, [answered]);
    const loading = state === "loading";
    useEffect(() => {
        if (!loading || !safety || !on) return;
        let current = true;
        void safety.answers.get(reportId).then((report) => {
            if (typeof report !== "string") kept(safety).set(reportId, report);
            if (current) setState(report);
        });
        return () => {
            current = false;
        };
    }, [loading, safety, on, reportId]);

    if (!safety || !on) return null;
    const report = typeof state === "string" ? null : state;
    const update = (next: ReportDetail) => {
        kept(safety).set(reportId, next);
        setState(next);
    };
    const reload = () => {
        kept(safety).delete(reportId);
        setState("loading");
    };

    return (
        <View
            style={{
                marginHorizontal: spacing.md,
                // As the other cards of the Inbox, so their words stand in one line.
                padding: ROW_START,
                gap: spacing.sm,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.surface,
            }}
        >
            <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
                <View
                    style={{
                        width: 40,
                        height: 40,
                        borderRadius: radius.full,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: colors.dangerSubtle,
                    }}
                >
                    <SymbolView
                        name="exclamationmark.bubble"
                        tintColor={colors.danger}
                        size={20}
                    />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                    <ThemedText accessibilityRole="header">
                        {report
                            ? format(t.titles[TITLE[report.kind]] ?? t.loading, {
                                  name: report.reporter || t.somebody,
                              })
                            : fallback}
                    </ThemedText>
                    {report ? <Facts report={report} chatName={chatName} /> : null}
                </View>
            </View>
            {state === "loading" ? <ActivityIndicator /> : null}
            {state === "failed" ? <Button title={t.retry} onPress={reload} /> : null}
            {state === "gone" ? <ThemedText variant="secondary">{goneText}</ThemedText> : null}
            {report ? (
                <>
                    <Copy report={report} />
                    <Answers safety={safety} report={report} onDone={update} onStale={reload} />
                </>
            ) : null}
        </View>
    );
}

function Facts({
    report,
    chatName,
}: {
    report: ReportDetail;
    chatName?: (chatId: string) => string | null;
}) {
    const all = useMessages().safety;
    const times = useTimes();
    const [now] = useState(() => Date.now());
    const due = answerDue(report, now);
    const chat = report.copy?.chatId ? chatName?.(report.copy.chatId) : null;
    const when = due
        ? format(all.answer.answerBy, { when: times.ahead(due, now, "inside") })
        : !report.outcome && report.escalated
          ? all.answer.supportToo
          : "";
    const reason = all.report.reasons[report.reason as ReportReason] ?? report.reason;
    return (
        <>
            <ThemedText variant="footnote" style={{ color: colors.danger, fontWeight: "600" }}>
                {reason}
            </ThemedText>
            <ThemedText variant="footnote">
                {[chat ?? report.team, when].filter(Boolean).join(" · ")}
            </ThemedText>
        </>
    );
}

/** The copy of what was reported, and the reporter's own words about it. */
function Copy({ report }: { report: ReportDetail }) {
    const t = useMessages().safety.answer;
    const times = useTimes();
    const [now] = useState(() => Date.now());
    const { copy } = report;
    const answer = report.kind === "assistant_answer";
    return (
        <>
            {copy ? (
                <View
                    style={{
                        gap: spacing.xs,
                        padding: spacing.md,
                        borderRadius: radius.card,
                        borderCurve: "continuous",
                        backgroundColor: colors.fill,
                    }}
                >
                    {copy.question ? (
                        <>
                            <ThemedText variant="footnote">{t.question}</ThemedText>
                            <ThemedText variant="secondary" style={{ color: colors.text }}>
                                {copy.question}
                            </ThemedText>
                        </>
                    ) : null}
                    <ThemedText variant="footnote">
                        {[
                            answer ? "Genos" : report.reported,
                            copy.sentAt ? times.moment(copy.sentAt, now) : "",
                        ]
                            .filter(Boolean)
                            .join(", ")}
                    </ThemedText>
                    {/* All of it: whoever answers must see where a link in it goes. */}
                    <ThemedText selectable variant="secondary" style={{ color: colors.text }}>
                        {copy.text}
                    </ThemedText>
                    {copy.files.map((file, index) => (
                        <ThemedText key={index} variant="footnote">
                            📎 {file}
                        </ThemedText>
                    ))}
                </View>
            ) : (
                <ThemedText variant="footnote">{t.copyGone}</ThemedText>
            )}
            {report.note ? (
                <ThemedText variant="secondary">
                    {format(t.note, { name: report.reporter || t.somebody, note: report.note })}
                </ThemedText>
            ) : null}
        </>
    );
}

function Answers({
    safety,
    report,
    onDone,
    onStale,
}: {
    safety: Safety;
    report: ReportDetail;
    onDone: (report: ReportDetail) => void;
    onStale: () => void;
}) {
    const all = useMessages().safety;
    const t = all.answer;
    const [busy, setBusy] = useState<"delete" | "handled" | "kept" | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    if (report.outcome) {
        return (
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                <LineSymbol name="checkmark" tintColor={colors.textSecondary} size={14} />
                <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                    {[t.outcomes[report.outcome] ?? report.outcome, report.answeredBy]
                        .filter(Boolean)
                        .join(" · ")}
                </ThemedText>
            </View>
        );
    }

    const run = async (what: NonNullable<typeof busy>, send: () => Promise<AnswerOutcome>) => {
        if (busy) return;
        setBusy(what);
        setProblem(null);
        const outcome = await send();
        setBusy(null);
        if (outcome === "stale") return onStale();
        if (typeof outcome === "string") {
            const text = outcome === "offline" ? all.block.offline : t.failed;
            haptics.error();
            announce(text);
            return setProblem(text);
        }
        haptics.success();
        announce(t.outcomes[outcome.outcome ?? "handled"]);
        onDone(outcome);
    };

    const kind = report.kind;
    const [deletes, asks] =
        kind === "message"
            ? [t.deleteMessage, t.deleteMessageTitle]
            : kind === "note"
              ? [t.deleteNote, t.deleteNoteTitle]
              : [t.deleteComment, t.deleteCommentTitle];
    const values = { name: report.reported || t.somebody };
    const remove = (tellAuthor: boolean) =>
        void run("delete", () => safety.answers.deleteItem(report.id, tellAuthor));
    const askFirst = () =>
        Alert.alert(asks, format(t.told, values), [
            { text: t.delete, style: "destructive", onPress: () => remove(true) },
            {
                text: format(t.deleteQuietly, values),
                style: "destructive",
                onPress: () => remove(false),
            },
            { text: all.block.cancel, style: "cancel" },
        ]);

    return (
        <>
            {problem ? (
                <ThemedText variant="footnote" style={{ color: colors.danger }}>
                    {problem}
                </ThemedText>
            ) : null}
            {/* One under the other: side by side, one stood alone on a second line. */}
            <View style={{ gap: spacing.sm }}>
                {report.canDelete ? (
                    <Button
                        title={deletes}
                        variant="danger"
                        small
                        busy={busy === "delete"}
                        disabled={busy !== null && busy !== "delete"}
                        onPress={askFirst}
                    />
                ) : null}
                <Button
                    title={t.handled}
                    accessibilityHint={t.handledHint}
                    small
                    busy={busy === "handled"}
                    disabled={busy !== null && busy !== "handled"}
                    onPress={() =>
                        void run("handled", () => safety.answers.answer(report.id, "handled"))
                    }
                />
                <Button
                    title={t.keep}
                    accessibilityHint={t.keepHint}
                    variant="neutral"
                    small
                    busy={busy === "kept"}
                    disabled={busy !== null && busy !== "kept"}
                    onPress={() =>
                        void run("kept", () => safety.answers.answer(report.id, "kept"))
                    }
                />
            </View>
        </>
    );
}
