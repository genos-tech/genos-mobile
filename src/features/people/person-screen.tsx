/** Who somebody is, and the way to write to them. The same page for everybody, oneself too. */
import { Stack, useIsFocused, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { Menu } from "@/components/menu";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ActionRow, DetailRow, HEAD_PICTURE, ProfileHead } from "@/components/profile";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useKnowsOffline, useOnline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { MessageBody } from "@/features/chat/message-body";
import { isLive, useHuddlesOn } from "@/features/huddle/huddle";
import { goToHuddle } from "@/features/huddle/open-huddle";
import { openAddress } from "@/features/links/open-address";
import {
    PersonSafety,
    UnblockButton,
    useIsBlocked,
    usePersonChoices,
    YouBlocked,
} from "@/features/safety/person-safety";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing, useLargeText } from "@/theme";
import { partnerId } from "@shared/chat-row";
import { format } from "@shared/format";
import { lastMoment, statusNow } from "@shared/my-profile";
import type { TeamPerson } from "@shared/profile-pictures";
import { readProfileText } from "@shared/profile-text";

import { MemberAdmin } from "./member-admin";
import { PresenceRow, useShowsPresence } from "./presence-row";
import { usePerson } from "./use-people";

const ONLY = placeOf(0, 1);
/** Of oneself without a row in the team's list, only the name and the address are known. */
const NOTHING = {
    title: "",
    team: "",
    about: "",
    status: "",
    statusUntil: null,
    place: "",
    timeZone: "",
    joined: null,
};
const MINUTE = 60_000;

/** "Asia/Tokyo" is Tokyo. Null when it names no city. */
const cityOf = (zone: string) =>
    zone.includes("/") ? zone.split("/").at(-1)!.replaceAll("_", " ") : null;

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
    const knowsOffline = useKnowsOffline();
    const presence = useShowsPresence();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const me = account?.userId ?? "";
    const data = useDataState();
    const starter = data.status === "ready" ? data.data.starter : null;
    const chats = data.status === "ready" ? data.data.chats : null;
    const calls = useHuddlesOn();
    const large = useLargeText();
    const { person: listed, state, retry } = usePerson(userId);
    // A guest is not in the team's list, and is somebody all the same.
    const own = account?.userId === userId ? { ...NOTHING, ...account } : null;
    /** As they were, while the page of somebody just removed from the team closes. */
    const [removed, setRemoved] = useState<TeamPerson | null>(null);
    const inTeam = listed ?? removed;
    const person = inTeam ?? own;
    const focused = useIsFocused();
    /** The chat may come when they have gone back, or on to something else. */
    const inFront = useRef(focused);
    useEffect(() => {
        inFront.current = focused;
        return () => {
            inFront.current = false;
        };
    }, [focused]);
    /** The button whose chat is being opened. */
    const [busy, setBusy] = useState<"message" | "call" | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    const gone = state === "gone" && !own && !removed;
    const about = readProfileText(person?.about ?? "");
    const shown = !!person && !gone;
    useEffect(() => {
        if (shown || gone) onReady?.();
    }, [shown, gone, onReady]);

    /** One of the two buttons. What it opens waits for the chat, which may have to be made. */
    const open = async (what: "message" | "call", failed: string, go: () => Promise<void>) => {
        if (!starter || busy) return;
        setBusy(what);
        setProblem(null);
        try {
            await go();
        } catch (error) {
            log.warn("person.no_chat", { name: (error as Error).name });
            if (!inFront.current) return;
            haptics.error();
            announce(failed);
            setProblem(failed);
        } finally {
            setBusy(null);
        }
    };
    const write = () =>
        open("message", words.noChat, async () => {
            const chat = await starter!.direct(userId);
            if (inFront.current) router.push(`/chat/${chat}`);
        });
    /** The same window as the headphones of the chat with them. */
    const call = () =>
        open("call", words.noCall, async () => {
            let chat = chats?.get().chats.find((one) => partnerId(one) === userId)?.id;
            if (!chat) {
                chat = await starter!.direct(userId);
                // The window says whom one calls, so the list must have the new chat.
                const where = await chats?.started(chat);
                if (where === "unread") throw new Error("unread");
                if (where === "elsewhere") {
                    if (!inFront.current) return;
                    haptics.error();
                    announce(t.newChat.failed.elsewhere);
                    return setProblem(t.newChat.failed.elsewhere);
                }
            }
            if (inFront.current) goToHuddle(chat, { join: isLive(chat) });
        });

    const mine = userId === me;
    const blocked = useIsBlocked(userId) && !mine;
    const name = person?.name || known || t.chat.someone;
    const there = online.has(userId);
    // Said only of somebody of the team, once those who are here have had time to report in.
    const away = !there && !mine && !!inTeam && knowsOffline;
    const status = statusNow(person, now);
    const until = status && person?.statusUntil;
    // Both are names of time zones: the one they chose, and the one of their browser.
    const zone = [person?.place, person?.timeZone].find((one) => one && times.clockIn(now, one));
    const time = zone && times.clockIn(now, zone);
    const ends = until
        ? format(t.status.until, { time: times.ahead(lastMoment(until), now, "inside") })
        : null;
    const details = person
        ? [
              time && {
                  name: words.time,
                  value: [time, cityOf(zone!)].filter(Boolean).join(t.project.between),
              },
              person.joined && {
                  name: words.joined,
                  // It may be years back, so with its year.
                  value: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                      person.joined
                  ),
              },
          ].filter((one) => !!one)
        : [];

    const noChat = problem ? (
        <ThemedText
            variant="secondary"
            style={{ color: colors.danger, textAlign: "center", marginHorizontal: spacing.lg }}
        >
            {problem}
        </ThemedText>
    ) : null;
    const subject = {
        userId,
        name,
        detail: [person?.title, person?.team].filter(Boolean).join(", "),
        picture: listed?.picture ?? "",
    };
    /** Report and block, also at the top, so that nobody has to look under the rows. */
    const choices = usePersonChoices(subject);
    const more = shown && !mine ? choices : [];
    const canCall = calls && !blocked;
    // For the picture of the window it opens.
    useTestPress("person-call", canCall && shown && !mine && starter ? call : null);
    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.lg }}
        >
            <Stack.Screen
                options={{
                    title: words.title,
                    headerRight: more.length
                        ? () => (
                              <Menu
                                  label={t.tasks.more}
                                  items={more.map((one) => ({ ...one, destructive: true }))}
                                  testPress="person-menu"
                                  style={{ width: MIN_TOUCH, height: MIN_TOUCH }}
                              >
                                  {(pressed) => (
                                      <View
                                          style={{
                                              width: MIN_TOUCH,
                                              height: MIN_TOUCH,
                                              alignItems: "center",
                                              justifyContent: "center",
                                              opacity: pressed ? 0.5 : 1,
                                          }}
                                      >
                                          <SymbolView
                                              name="ellipsis"
                                              tintColor={colors.text}
                                              size={22}
                                          />
                                      </View>
                                  )}
                              </Menu>
                          )
                        : undefined,
                }}
            />
            {mine && listed ? (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button onPress={() => router.push("/edit-profile")}>
                        {words.edit}
                    </Stack.Toolbar.Button>
                </Stack.Toolbar>
            ) : null}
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
                    there ? t.chats.row.online : away && words.presence.offline,
                ]
                    .filter(Boolean)
                    .join(" · ")}
                status={
                    status && !mine ? (
                        <ThemedText
                            accessibilityLabel={`${words.status}, ${[status, ends].filter(Boolean).join(" ")}`}
                            style={{ textAlign: "center" }}
                        >
                            {status}
                            {ends ? (
                                <ThemedText style={{ color: colors.textSecondary }}>
                                    {` ${ends}`}
                                </ThemedText>
                            ) : null}
                        </ThemedText>
                    ) : null
                }
            />

            {shown && !mine ? <YouBlocked userId={userId} name={name} /> : null}

            {shown && blocked ? <UnblockButton userId={userId} name={name} /> : null}

            {shown && !mine && !blocked && starter ? (
                <View style={{ gap: spacing.sm }}>
                    <View
                        style={
                            canCall
                                ? {
                                      // One above the other where two would cut their words.
                                      flexDirection: large ? "column" : "row",
                                      gap: spacing.sm,
                                      marginHorizontal: spacing.md,
                                  }
                                : { alignItems: "center" }
                        }
                    >
                        <Button
                            title={words.message}
                            variant="primary"
                            busy={busy === "message"}
                            // One at a time: a tap that would be dropped must look so.
                            disabled={busy === "call"}
                            icon={
                                <LineSymbol
                                    name="bubble.left.and.bubble.right"
                                    tintColor={colors.onAccent}
                                    size={18}
                                />
                            }
                            onPress={() => void write()}
                            style={canCall && !large ? { flex: 1 } : undefined}
                        />
                        {canCall ? (
                            <Button
                                title={words.call}
                                busy={busy === "call"}
                                disabled={busy === "message"}
                                icon={
                                    <LineSymbol
                                        name="phone.fill"
                                        tintColor={colors.text}
                                        size={18}
                                    />
                                }
                                onPress={() => void call()}
                                style={large ? undefined : { flex: 1 }}
                            />
                        ) : null}
                    </View>
                    {noChat}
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
                    {/* Blocked, one comes to unblock: writing is a row under that button. */}
                    {blocked && starter ? (
                        <View style={{ gap: spacing.sm }}>
                            <ActionRow
                                place={ONLY}
                                icon="bubble.left.and.bubble.right"
                                // Nothing can be written there while the block stands.
                                text={words.seeChat}
                                opens
                                busy={busy === "message"}
                                onPress={() => void write()}
                            />
                            {noChat}
                        </View>
                    ) : null}
                    {mine && listed ? (
                        <View>
                            <PresenceRow place={{ first: true, last: false }} />
                            <ActionRow
                                place={{ first: !presence, last: true }}
                                icon="face.smiling"
                                text={status || t.status.empty}
                                detail={ends ?? undefined}
                                opens
                                onPress={() => router.push("/status")}
                            />
                        </View>
                    ) : null}
                    {about.length ? (
                        <CardRow {...ONLY} apart style={{ paddingVertical: 11 }}>
                            <MessageBody blocks={about} gap={spacing.sm} selectable />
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
                    {inTeam && !inTeam.team && !mine ? (
                        <MemberAdmin
                            person={inTeam}
                            me={me}
                            onRemove={() => setRemoved(inTeam)}
                            onRemoved={() => {
                                if (inFront.current) router.back();
                            }}
                        />
                    ) : null}
                    {mine ? null : <PersonSafety {...subject} />}
                </>
            )}
        </ScrollView>
    );
}
