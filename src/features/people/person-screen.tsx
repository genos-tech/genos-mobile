/** Who somebody is, and the way to write to them. The same page for everybody, oneself too. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ActionRow, DetailRow, HEAD_PICTURE, ProfileHead } from "@/components/profile";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useOnline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { openAddress } from "@/features/links/open-address";
import { PersonSafety, YouBlocked } from "@/features/safety/person-safety";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";

import { usePerson } from "./use-people";

const ONLY = placeOf(0, 1);
const MINUTE = 60_000;

/** The time now, for a clock without seconds. */
function useMinute(): number {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setTimeout(() => setNow(Date.now()), MINUTE - (now % MINUTE));
        return () => clearTimeout(timer);
    }, [now]);
    return now;
}

export function PersonScreen({
    userId,
    name: known,
    onReady,
}: {
    userId: string;
    /** What the screen before knew them by. */
    name: string;
    onReady?: () => void;
}) {
    const t = useMessages();
    const words = t.person;
    const router = useRouter();
    const language = useLanguage();
    const now = useMinute();
    const times = useTimes();
    const online = useOnline();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const data = useDataState();
    const starter = data.status === "ready" ? data.data.starter : null;
    const { person, state, retry } = usePerson(userId);
    const [writing, setWriting] = useState(false);
    const [problem, setProblem] = useState(false);

    const gone = state === "gone";
    const shown = !!person && !gone;
    useEffect(() => {
        if (shown || gone) onReady?.();
    }, [shown, gone, onReady]);

    const write = async () => {
        if (!starter || writing) return;
        setWriting(true);
        setProblem(false);
        try {
            router.push(`/chat/${await starter.direct(userId)}`);
        } catch (error) {
            log.warn("person.no_chat", { name: (error as Error).name });
            haptics.error();
            announce(words.noChat);
            setProblem(true);
        }
        setWriting(false);
    };

    const mine = userId === me;
    const name = person?.name || known || t.chat.someone;
    const there = !mine && online.has(userId);
    const status =
        person && !(person.statusUntil && person.statusUntil <= now) ? person.status : "";
    const time = person?.timeZone ? times.clockIn(now, person.timeZone) : null;
    const details = person
        ? [
              status && { name: words.status, value: status },
              time && {
                  name: words.time,
                  value: [time, person.place].filter(Boolean).join(t.project.between),
              },
              !time && person.place && { name: words.place, value: person.place },
              person.joined && {
                  name: words.joined,
                  // It may be years back, so with its year.
                  value: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                      person.joined
                  ),
              },
          ].filter((one) => !!one)
        : [];

    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.lg }}
        >
            <Stack.Screen options={{ title: words.title }} />
            {person && state === "failed" ? (
                <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                    <Pill grouped icon="wifi.slash" text={t.project.old} />
                </View>
            ) : null}
            <ProfileHead
                picture={<Avatar name={name} size={HEAD_PICTURE} userId={userId} online={there} />}
                name={mine ? format(t.chats.row.self, { name }) : name}
                line={[
                    person?.title,
                    person?.team && format(t.project.from, { team: person.team }),
                    there && t.chats.row.online,
                ]
                    .filter(Boolean)
                    .join(" · ")}
            />

            {shown && !mine ? <YouBlocked userId={userId} name={name} /> : null}

            {shown && !mine && starter ? (
                <View style={{ alignItems: "center", gap: spacing.sm }}>
                    <Button
                        title={words.message}
                        variant="primary"
                        busy={writing}
                        icon={
                            <SymbolView
                                name="bubble.left.and.bubble.right"
                                tintColor={colors.onAccent}
                                size={18}
                            />
                        }
                        onPress={() => void write()}
                    />
                    {problem ? (
                        <ThemedText
                            variant="secondary"
                            style={{
                                color: colors.danger,
                                textAlign: "center",
                                marginHorizontal: spacing.lg,
                            }}
                        >
                            {words.noChat}
                        </ThemedText>
                    ) : null}
                </View>
            ) : null}

            {gone ? (
                <EmptyPlace>
                    <Message icon="person.slash" title={words.gone.title} body={words.gone.body} />
                </EmptyPlace>
            ) : !person ? (
                state === "failed" ? (
                    <EmptyPlace>
                        <Message
                            icon="exclamationmark.circle"
                            title={words.failed.title}
                            body={words.failed.body}
                        >
                            <Button title={t.error.retry} onPress={retry} />
                        </Message>
                    </EmptyPlace>
                ) : (
                    <ActivityIndicator
                        accessibilityLabel={t.loading}
                        style={{ marginTop: spacing.lg }}
                    />
                )
            ) : (
                <>
                    {person.about ? (
                        <CardRow {...ONLY} style={{ paddingVertical: 11 }}>
                            <ThemedText selectable>{person.about}</ThemedText>
                        </CardRow>
                    ) : null}
                    {person.email ? (
                        <ActionRow
                            place={ONLY}
                            icon="envelope"
                            text={person.email}
                            color="accentText"
                            onPress={() => openAddress(`mailto:${person.email}`)}
                        />
                    ) : null}
                    {details.length ? (
                        <View>
                            {details.map((detail, index) => (
                                <DetailRow
                                    key={detail.name}
                                    place={placeOf(index, details.length)}
                                    name={detail.name}
                                    value={detail.value}
                                />
                            ))}
                        </View>
                    ) : null}
                    {mine ? null : (
                        <PersonSafety
                            userId={userId}
                            name={name}
                            detail={[person.title, person.team].filter(Boolean).join(", ")}
                            picture={person.picture}
                        />
                    )}
                </>
            )}
        </ScrollView>
    );
}
