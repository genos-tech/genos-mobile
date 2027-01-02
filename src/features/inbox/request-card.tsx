import type { SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode, useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { spokenActions } from "@/components/swipe";
import type { TextFieldRef } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useShowField } from "@/features/tasks/field-in-view";
import { noonOf } from "@/features/capture/use-capture";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { Face } from "@/features/people/face";
import { openPerson } from "@/features/people/open-person";
import { useMessages } from "@/i18n";
import { ReportRequest } from "@/features/safety/report-request";
import { useSafetyOn } from "@/features/safety/use-safety";
import type { Times } from "@/i18n/time";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, MIN_TOUCH, radius, spacing, type, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { Request, Verdict } from "@shared/inbox";
import {
    type ChatNames,
    INBOX_PATH,
    questionTarget,
    requestRow,
    type Sentence,
    spoken,
    type Target,
} from "@shared/inbox-row";
import { canAnswer, type Item, ItemType, type Question } from "@shared/inbox-server";

import { Tile } from "./picture";
import { SentenceText } from "./sentence-text";

/** The server takes no longer answer. */
const MOST_LETTERS = 1000;
const AVATAR = 40;
const GAP = 12;

export interface RequestActions {
    open: (target: Target) => void;
    answer: (key: string, answer: { choice: string } | { text: string }) => void;
    /** An answer that is not sent yet. */
    takeBack: (key: string) => void;
    decide: (key: string, verdict: Verdict) => void;
    type: (key: string, text: string) => void;
}

interface Props {
    request: Request;
    userId: string;
    names: ChatNames;
    times: Times;
    now: number;
    draft: string;
    offline: boolean;
    actions: RequestActions;
    /** What is said of a question that was answered here, instead of "Answered: …". */
    answeredText?: (answer: string) => string;
    /** It stands on the task it is about, which it then neither names nor opens. */
    here?: boolean;
}

/** Something that waits for this person's answer. The answer takes the place of the buttons. */
export const RequestCard = memo(function RequestCard(props: Props) {
    const safetyOn = useSafetyOn();
    const { entry } = props.request;
    if (entry.kind === "question") return <QuestionCard {...props} question={entry} />;
    if (safetyOn && entry.type === ItemType.contentReport) {
        return <ReportRequest item={entry} names={props.names} />;
    }
    return <ItemCard {...props} item={entry} />;
});

function QuestionCard({
    question,
    request,
    userId,
    times,
    now,
    draft,
    offline,
    actions,
    answeredText,
    here,
}: Props & { question: Question }) {
    const t = useMessages();
    const said = useSpokenEmoji();
    const { key, askedBy, options } = question;
    // A question with ready answers takes other words too. What was typed is shown again.
    const [writing, setWriting] = useState(false);
    const own = writing || !!draft.trim();
    useTestPress("inbox-other", options.length ? () => setWriting(true) : null);
    const target = questionTarget(question);
    const task = [question.displayId, question.title].filter(Boolean).join(" ");
    const day = question.due && times.coming(noonOf(question.due), now, "inside");
    // The server says which button it is: a recommendation may go on to say why.
    const recommended = options.find((option) => option === question.recommendedOption);
    // Somebody else is named. This person's own question names the app it came from.
    const from =
        askedBy && askedBy.userId !== userId && askedBy.name ? askedBy.name : question.app;
    // The star is on its button, too. These words keep the reason there to read.
    const recommendation =
        question.recommendation && `${t.inbox.question.recommended}: ${question.recommendation}`;
    return (
        <Card
            picture={<Tile icon="questionmark.circle.fill" size={24} />}
            sentence={{ before: question.text, name: "", after: "" }}
            meta={[
                [
                    {
                        text: from
                            ? format(t.inbox.question.from, { name: from })
                            : t.inbox.question.own,
                    },
                    ...(recommendation
                        ? [{ icon: "star.fill" as const, text: recommendation }]
                        : []),
                ],
                [
                    ...(task && !here ? [{ icon: icons.task, text: task }] : []),
                    ...(day
                        ? [
                              {
                                  icon: "clock" as const,
                                  text: format(t.inbox.question.due, { day }),
                              },
                          ]
                        : []),
                ],
            ]}
            opens={task}
            onOpen={target && !here ? () => actions.open(target) : undefined}
        >
            <Outcome
                request={request}
                person=""
                offline={offline}
                answeredText={answeredText}
                onUndo={() => actions.takeBack(key)}
            >
                {options.length ? (
                    options.map((option) => (
                        <Button
                            key={option}
                            small
                            variant={option === recommended ? "primary" : "neutral"}
                            icon={
                                option === recommended ? (
                                    <LineSymbol
                                        name="star.fill"
                                        tintColor={colors.onAccent}
                                        size={15}
                                    />
                                ) : undefined
                            }
                            title={said(option)}
                            accessibilityHint={
                                option === recommended ? t.inbox.question.recommended : undefined
                            }
                            onPress={() => actions.answer(key, { choice: option })}
                        />
                    ))
                ) : (
                    <OwnWords
                        text={draft}
                        onChange={(text) => actions.type(key, text)}
                        onSend={() => actions.answer(key, { text: draft.trim() })}
                    />
                )}
                {!options.length ? null : own ? (
                    <View style={{ width: "100%", flexDirection: "row" }}>
                        <OwnWords
                            focused={writing}
                            text={draft}
                            onChange={(text) => actions.type(key, text)}
                            onSend={() => actions.answer(key, { text: draft.trim() })}
                        />
                    </View>
                ) : (
                    <Button
                        small
                        variant="link"
                        title={t.inbox.question.other}
                        onPress={() => setWriting(true)}
                    />
                )}
            </Outcome>
        </Card>
    );
}

const ABOUT_ICON: Record<number, SymbolViewProps["name"]> = {
    [ItemType.project]: icons.task,
    [ItemType.note]: "doc.text",
};

/** A share says what kind of thing it is. */
const SHARED_ICON: Record<string, SymbolViewProps["name"]> = {
    project: icons.task,
    channel: "bubble.left.and.bubble.right",
    note_folder: "folder",
};

function ItemCard({ item, request, names, times, now, offline, actions }: Props & { item: Item }) {
    const t = useMessages();
    const row = requestRow(item, t.inbox.words, t.chats.row, names);
    const { target, until } = row;
    const shared = item.type === ItemType.share ? String(item.optionals.object_type ?? "") : "";
    const about = row.about
        ? [
              {
                  icon: SHARED_ICON[shared] ?? ABOUT_ICON[item.type] ?? "person.2",
                  text: row.about,
              },
          ]
        : [];
    // What an answer, or none, leads to.
    const note: Fact | null = until
        ? {
              icon: "clock",
              text: format(t.inbox.until, { day: times.coming(until, now, "inside") }),
          }
        : item.type === ItemType.connection
          ? { icon: "info.circle", text: t.inbox.connectionNote }
          : item.type === ItemType.share
            ? { icon: "info.circle", text: t.inbox.shareNote }
            : null;

    const approve = () => {
        const send = () => actions.decide(item.key, "approved");
        // The one answer that cannot be taken back from here.
        if (item.type !== ItemType.ownership) return send();
        const values = { name: row.person, team: row.about };
        Alert.alert(
            format(t.inbox.giveTeam.title, values),
            format(t.inbox.giveTeam.body, values),
            [
                { text: t.inbox.giveTeam.cancel, style: "cancel" },
                { text: t.inbox.approve, style: "destructive", onPress: send },
            ]
        );
    };

    return (
        <Card
            picture={<Face name={row.person} size={AVATAR} userId={row.userId} />}
            who={row.userId ? { id: row.userId, name: row.person } : null}
            sentence={row.sentence}
            meta={[about, note && request.result === null ? [note] : []]}
            opens={row.about}
            onOpen={target ? () => actions.open(target) : undefined}
        >
            <Outcome
                request={request}
                person={row.person}
                offline={offline}
                approved={t.inbox.acceptedIn[shared as keyof typeof t.inbox.acceptedIn]}
            >
                {canAnswer(item) ? (
                    <>
                        <Button
                            small
                            variant="primary"
                            title={t.inbox.approve}
                            onPress={approve}
                        />
                        <Button
                            small
                            variant="neutral"
                            title={t.inbox.reject}
                            onPress={() => actions.decide(item.key, "rejected")}
                        />
                    </>
                ) : (
                    // It needs more explaining than a card has room for.
                    <Button
                        small
                        variant="neutral"
                        accessibilityRole="link"
                        title={t.inbox.website}
                        onPress={() => actions.open({ web: INBOX_PATH })}
                    />
                )}
            </Outcome>
        </Card>
    );
}

type Fact = { icon?: SymbolViewProps["name"]; text: string };

function Card({
    picture,
    sentence,
    meta,
    opens,
    onOpen,
    who,
    children,
}: {
    picture: ReactNode;
    /** Whose page the picture opens. */
    who?: { id: string; name: string } | null;
    sentence: Sentence;
    /** Lines of small facts. */
    meta: Fact[][];
    /** The name of what a tap opens. */
    opens: string;
    onOpen: (() => void) | undefined;
    children: ReactNode;
}) {
    const t = useMessages();
    const large = useLargeText();
    const facts = meta.filter((line) => line.length);
    return (
        <View
            style={{
                gap: GAP,
                marginBottom: 10,
                marginHorizontal: spacing.md,
                padding: 14,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.surface,
            }}
        >
            <Press
                accessible
                accessibilityRole={onOpen ? "button" : "text"}
                accessibilityLabel={[
                    spoken(sentence),
                    ...facts.map((line) => line.map((fact) => fact.text).join(", ")),
                ].join(". ")}
                accessibilityHint={
                    onOpen && opens ? format(t.inbox.open, { name: opens }) : undefined
                }
                {...(who &&
                    spokenActions({
                        key: "person",
                        title: t.person.title,
                        run: () => openPerson(who.id, who.name),
                    }))}
                disabled={!onOpen}
                onPress={onOpen}
                style={{
                    flexDirection: large ? "column" : "row",
                    gap: GAP,
                }}
            >
                {picture}
                <View style={{ flex: large ? undefined : 1 }}>
                    <SentenceText
                        sentence={sentence}
                        nameWeight="700"
                        style={{ fontWeight: "500" }}
                    />
                    {facts.map((line, index) => (
                        <View
                            key={index}
                            style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                alignItems: "center",
                                rowGap: 2,
                                columnGap: spacing.sm,
                                marginTop: 3,
                            }}
                        >
                            {line.map(({ icon, text }) => (
                                <View
                                    key={text}
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: spacing.xs,
                                        maxWidth: "100%",
                                    }}
                                >
                                    {icon ? (
                                        <LineSymbol
                                            name={icon}
                                            tintColor={colors.textTertiary}
                                            size={icon === "star.fill" ? 12 : 14}
                                        />
                                    ) : null}
                                    <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                                        {text}
                                    </ThemedText>
                                </View>
                            ))}
                        </View>
                    ))}
                </View>
            </Press>
            <View style={{ gap: spacing.sm, paddingStart: large ? 0 : AVATAR + GAP }}>
                {children}
            </View>
        </View>
    );
}

/** The buttons, or what came of them. */
function Outcome({
    request,
    person,
    offline,
    approved,
    answeredText,
    onUndo,
    children,
}: {
    request: Request;
    person: string;
    offline: boolean;
    onUndo?: () => void;
    /** Said instead of "Approved", where there is more to say. */
    approved?: string;
    answeredText?: Props["answeredText"];
    children: ReactNode;
}) {
    const t = useMessages();
    const large = useLargeText();
    // What was there when the card came is read with the card. Only news is spoken by itself.
    const shown = useRef(false);
    useEffect(() => {
        shown.current = true;
    }, []);
    const { waiting, refused, result, undoable } = request;
    if (!waiting && !result) {
        return (
            <>
                {refused ? (
                    <Said
                        shown={shown}
                        icon="exclamationmark.circle.fill"
                        text={t.inbox.result.refused}
                    />
                ) : null}
                <View
                    style={{
                        flexDirection: large ? "column" : "row",
                        flexWrap: large ? "nowrap" : "wrap",
                        gap: spacing.sm,
                    }}
                >
                    {children}
                </View>
            </>
        );
    }
    const line = (
        <Line
            request={request}
            person={person}
            offline={offline}
            approved={approved}
            answeredText={answeredText}
            shown={shown}
        />
    );
    if (!undoable || !onUndo) return line;
    return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
            <View style={{ flexGrow: 1, flexShrink: 1 }}>{line}</View>
            <Button small variant="link" title={t.inbox.question.undo} onPress={onUndo} />
        </View>
    );
}

function Line({
    request: { waiting, result },
    person,
    offline,
    approved,
    answeredText,
    shown,
}: {
    request: Request;
    person: string;
    offline: boolean;
    approved?: string;
    answeredText?: Props["answeredText"];
    shown: Shown;
}) {
    const words = useMessages().inbox;
    const t = words.result;
    if (waiting) {
        const what =
            waiting.do === "answer"
                ? (waiting.choice ?? waiting.text ?? "")
                : waiting.verdict === "approved"
                  ? words.approve
                  : words.reject;
        return (
            <Said shown={shown} icon="clock" text={`${what}. ${offline ? t.later : t.sending}`} />
        );
    }
    switch (result?.is) {
        case "answered":
            return (
                <Said
                    shown={shown}
                    icon="checkmark.circle.fill"
                    text={answeredText?.(result.answer) ?? format(t.answered, result)}
                />
            );
        case "approved":
        case "rejected":
            return result.notTold ? (
                <Said
                    shown={shown}
                    icon="exclamationmark.circle.fill"
                    text={`${t[result.is]}. ${format(t.notTold, { name: person })}`}
                />
            ) : (
                <Said
                    shown={shown}
                    icon="checkmark.circle.fill"
                    text={result.is === "approved" && approved ? approved : t[result.is]}
                />
            );
        case "already":
            return (
                <Said
                    shown={shown}
                    icon="info.circle.fill"
                    text={format(result.by ? t.alreadyBy : t.already, {
                        name: result.by,
                        answer: result.answer,
                    })}
                />
            );
        case "already-decided":
            return (
                <Said
                    shown={shown}
                    icon="info.circle.fill"
                    text={result.verdict === "approved" ? t.alreadyApproved : t.alreadyRejected}
                />
            );
        default:
            return <Said shown={shown} icon="info.circle.fill" text={t.closed} />;
    }
}

const TONE = {
    "checkmark.circle.fill": colors.ok,
    "exclamationmark.circle.fill": colors.danger,
    "info.circle.fill": colors.info,
    clock: colors.textTertiary,
} as const;

type Shown = { readonly current: boolean };

/** Appears where the buttons were, so it is also read aloud. */
function Said({
    icon,
    text,
    shown,
}: {
    icon: keyof typeof TONE;
    text: string;
    /** Whether the card was there before. */
    shown: Shown;
}) {
    const said = useSpokenEmoji();
    useEffect(() => {
        if (shown.current) announce(said(text));
    }, [text, shown, said]);
    return (
        <View
            accessible
            accessibilityRole="text"
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: MIN_TOUCH,
            }}
        >
            <LineSymbol name={icon} tintColor={TONE[icon]} size={17} />
            <ThemedText variant="secondary" style={{ flexShrink: 1 }}>
                {text}
            </ThemedText>
        </View>
    );
}

/** For a question without options. What is typed is kept until it is sent. */
function OwnWords({
    text,
    onChange,
    onSend,
    focused,
}: {
    /** Just asked for: the keyboard comes with it. */
    focused?: boolean;
    text: string;
    onChange: (text: string) => void;
    onSend: () => void;
}) {
    const t = useMessages().inbox.question;
    const field = useRef<TextFieldRef>(null);
    // On a task's page the list must bring the field over the keyboard. Elsewhere it does nothing.
    const box = useRef<ComponentRef<typeof View>>(null);
    const show = useShowField();
    useTestPress("inbox-answer", () => field.current?.focus());
    return (
        <View ref={box} style={{ flex: 1, gap: spacing.sm, alignItems: "flex-start" }}>
            <TextInput
                ref={field}
                autoFocus={focused}
                accessibilityLabel={t.write}
                placeholder={t.write}
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.accent}
                multiline
                maxLength={MOST_LETTERS}
                defaultValue={text}
                onChangeText={onChange}
                onFocus={() => show(box.current)}
                style={[
                    type.body.style,
                    {
                        alignSelf: "stretch",
                        minHeight: MIN_TOUCH,
                        paddingHorizontal: GAP,
                        paddingVertical: 10,
                        borderRadius: GAP,
                        borderCurve: "continuous",
                        backgroundColor: colors.fill,
                    },
                ]}
            />
            <Button
                small
                variant="primary"
                title={t.send}
                disabled={!text.trim()}
                onPress={onSend}
            />
        </View>
    );
}
