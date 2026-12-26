/** A change that Genos wants to make. Nothing happens before the person says yes. */
import { useMemo } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { MessageBody } from "@/features/chat/message-body";
import { EmojiText } from "@/features/emoji/emoji-text";
import { openTarget } from "@/features/links/open-target";
import { STATUS, StatusIcon } from "@/features/tasks/status";
import { type Messages, useMessages } from "@/i18n";
import { type Times, useTimes } from "@/i18n/time";
import { colors, radius, spacing, useLargeText } from "@/theme";
import type { Ask } from "@shared/ask";
import {
    addressesOf,
    type Change,
    type ChangeRow,
    changeOf,
    subjectSource,
} from "@shared/ask-change";
import type { AskCard } from "@shared/ask-events";
import { type AskSource, sourceTarget } from "@shared/ask-sources";
import { format } from "@shared/format";
import { readMarkdown } from "@shared/markdown";

import { Card } from "./card";

const isStatus = (value: string): value is keyof typeof STATUS => Object.hasOwn(STATUS, value);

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
    sources,
    sessionId,
    offline,
}: {
    ask: Ask | null;
    card: AskCard;
    /** What the answer found: also the task that is changed. */
    sources: AskSource[];
    sessionId: string | null;
    offline: boolean;
}) {
    const change = useMemo(() => changeOf(card), [card]);
    return change ? (
        <Allow change={change} sources={sources} ask={ask} offline={offline} />
    ) : (
        <OnTheWeb ask={ask} sessionId={sessionId} offline={offline} />
    );
}

/** All of the change, and a yes and a no that say what they do. */
function Allow({
    change,
    sources,
    ask,
    offline,
}: {
    change: Change;
    sources: AskSource[];
    ask: Ask | null;
    offline: boolean;
}) {
    const t = useMessages().ask;
    const { kind, subject, rows, body, final } = change;
    const blocks = useMemo(() => (body?.text ? readMarkdown(body.text) : []), [body]);
    const addresses = useMemo(() => addressesOf(body?.text ?? ""), [body]);
    const about = subjectSource(change, sources);
    const target = about && sourceTarget(about);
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
                {kind === "createTask" || kind === "note" ? (
                    <EmojiText variant="title3" text={subject} />
                ) : (
                    // Another task than the one that was meant shows here, so it can be opened.
                    <EmojiText
                        variant="title3"
                        accessibilityRole={target ? "link" : undefined}
                        onPress={target ? () => openTarget(target) : undefined}
                        style={target ? { color: colors.accentText } : null}
                        text={[subject, about?.title].filter(Boolean).join(" ")}
                    />
                )}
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
                    {addresses.map((address) => (
                        <ThemedText key={address} variant="footnote">
                            {format(t.change.leads, { address })}
                        </ThemedText>
                    ))}
                </View>
            ) : kind === "createTask" ? (
                <ThemedText variant="footnote">{t.change.text.none}</ThemedText>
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
            <ThemedText variant="footnote">{final ? t.change.final : t.change.safe}</ThemedText>
        </View>
    );
}

/** A value as the rest of the app says it. */
function said(field: ChangeRow["field"], value: string, messages: Messages, times: Times): string {
    switch (field) {
        case "due":
        case "start":
            return times.date(value);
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

function Row({ row }: { row: ChangeRow }) {
    const messages = useMessages();
    const t = messages.ask.change;
    const large = useLargeText();
    const times = useTimes();
    const { field, value, before } = row;
    const label = t.fields[field];
    const now = value ? said(field, value, messages, times) : t.removed;
    const was = before && format(t.before, { value: said(field, before, messages, times) });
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {field === "status" && isStatus(value) ? (
                        <StatusIcon status={value} size={17} />
                    ) : null}
                    <ThemedText variant="secondary" style={{ color: colors.text, flexShrink: 1 }}>
                        {now}
                    </ThemedText>
                </View>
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
