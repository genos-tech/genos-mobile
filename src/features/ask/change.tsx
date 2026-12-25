/** A change that Genos wants to make. Nothing happens before the person says yes. */
import { useMemo } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { MessageBody } from "@/features/chat/message-body";
import { openTarget } from "@/features/links/open-target";
import { type Messages, useMessages } from "@/i18n";
import { type Times, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, radius, spacing, useLargeText } from "@/theme";
import type { Ask } from "@shared/ask";
import { type Change, type ChangeRow, changeOf } from "@shared/ask-change";
import type { AskCard } from "@shared/ask-events";
import { format } from "@shared/format";
import { readMarkdown } from "@shared/markdown";
import { dayOf } from "@shared/task-list";

import { Card } from "./card";

const titleOf = ({ kind, subject }: Change, t: Messages["ask"]) =>
    format(t.change.ask[kind], { name: subject });

/** What a screen reader is told when Genos asks. */
export function changeTitle(card: AskCard, t: Messages["ask"]): string {
    const change = changeOf(card);
    return change ? titleOf(change, t) : t.change.title;
}

export function Waiting({
    ask,
    card,
    sessionId,
    offline,
}: {
    ask: Ask | null;
    card: AskCard;
    sessionId: string | null;
    offline: boolean;
}) {
    const change = useMemo(() => changeOf(card), [card]);
    return change ? (
        <Allow change={change} ask={ask} offline={offline} />
    ) : (
        <OnTheWeb ask={ask} sessionId={sessionId} offline={offline} />
    );
}

/** All of the change, and a yes and a no that say what they do. */
function Allow({ change, ask, offline }: { change: Change; ask: Ask | null; offline: boolean }) {
    const t = useMessages().ask;
    const { kind, subject, rows, body, final } = change;
    const blocks = useMemo(() => (body?.text ? readMarkdown(body.text) : []), [body]);
    return (
        <View
            style={{
                gap: 12,
                padding: spacing.md,
                borderRadius: radius.group,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <View style={{ gap: 2 }}>
                <ThemedText
                    variant="footnote"
                    accessibilityRole="header"
                    style={{ fontWeight: "600" }}
                >
                    {titleOf(change, t)}
                </ThemedText>
                {/* A comment names its task in the line above. */}
                {kind === "comment" ? null : <ThemedText variant="title3">{subject}</ThemedText>}
            </View>
            {rows.length ? (
                <View style={{ gap: spacing.sm }}>
                    {rows.map((row) => (
                        <Row key={row.field} row={row} />
                    ))}
                </View>
            ) : null}
            {body ? (
                <View style={{ gap: spacing.xs }}>
                    {body.as === "new" ? null : (
                        <ThemedText variant="footnote">{t.change.text[body.as]}</ThemedText>
                    )}
                    {body.text ? <MessageBody blocks={blocks} gap={spacing.sm} /> : null}
                </View>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                <Button
                    small
                    variant="primary"
                    title={t.change.yes[kind]}
                    disabled={offline}
                    onPress={() => void ask?.decide("approve")}
                    style={{ flexGrow: 1 }}
                />
                <Button
                    small
                    variant="neutral"
                    title={t.change.not[kind]}
                    disabled={offline}
                    onPress={() => void ask?.decide("reject")}
                    style={{ flexGrow: 1, backgroundColor: colors.fill2 }}
                />
            </View>
            <ThemedText variant="footnote">
                {final ? `${t.change.safe} ${t.change.final}` : t.change.safe}
            </ThemedText>
        </View>
    );
}

/** A value as the rest of the app says it. */
function said(field: ChangeRow["field"], value: string, messages: Messages, on: SaidOn): string {
    switch (field) {
        case "due":
        case "start":
            return on.times.date(dayOf(value), on.today);
        case "priority": {
            const names: Record<string, string> = messages.tasks.priorities;
            return names[value.toLowerCase()] ?? value;
        }
        case "place": {
            const names: Record<string, string> = messages.ask.change.places;
            return names[value] ?? value;
        }
        default:
            return value;
    }
}
interface SaidOn {
    times: Times;
    today: number;
}

function Row({ row }: { row: ChangeRow }) {
    const messages = useMessages();
    const t = messages.ask.change;
    const large = useLargeText();
    const on = { times: useTimes(), today: useToday() };
    const { field, value, before } = row;
    const label = t.fields[field];
    const now = value ? said(field, value, messages, on) : t.removed;
    const was = before && format(t.before, { value: said(field, before, messages, on) });
    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={[`${label}: ${now}`, was].filter(Boolean).join(". ")}
            style={large ? null : { flexDirection: "row", gap: 12 }}
        >
            <ThemedText variant="secondary" style={large ? null : { width: "32%" }}>
                {label}
            </ThemedText>
            <View style={large ? null : { flex: 1 }}>
                <ThemedText variant="secondary" style={{ color: colors.text }}>
                    {now}
                </ThemedText>
                {was ? <ThemedText variant="footnote">{was}</ThemedText> : null}
            </View>
        </View>
    );
}

/** What a phone cannot show in full is looked at and allowed on the web. A no can be said here. */
function OnTheWeb({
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
