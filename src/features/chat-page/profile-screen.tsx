/** What a chat is, who is in it, and what this person can set for it. */
import { router, Stack } from "expo-router";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { MovingList } from "@/components/moving-list";
import { Pill } from "@/components/pill";
import {
    ActionRow,
    DetailRow,
    firstOf,
    HEAD_PICTURE,
    PersonRow,
    ProfileHead,
} from "@/components/profile";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { ShowMoreRow, useShowAll } from "@/components/show-more-row";
import { useChatAct } from "@/features/chats/use-chat-swipe";
import { useChat, useChats, useIsOffline, useOnline } from "@/features/chats/use-chats";
import { memberMenu, ownerRows, type Row } from "@/features/people/managed-rows";
import { openPerson } from "@/features/people/open-person";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, spacing } from "@/theme";
import { canArchive, canEditGroup, canGiveAway, canSetRole, canTakeOut } from "@shared/chat-admin";
import { canAddPeople, leaving, MOST_PEOPLE, roomFor } from "@shared/chat-members";
import { type ChatMember, profileName, readChatProfile } from "@shared/chat-profile";
import { chatName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";

import { useLeaving } from "./use-leaving";
import { useManagingChat } from "./use-managing";
import { usePins } from "./use-pins";
import { useChatProfile, useHiddenAfter } from "./use-chat-profile";

const NOBODY: ChatMember[] = [];
const keyOf = (member: ChatMember) => member.userId;

export function ChatProfileScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const words = t.chatPage;
    const language = useLanguage();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const row = useChat(id);
    const { list } = useChats();
    const offline = useIsOffline();
    const online = useOnline();
    const act = useChatAct();
    const hiddenAfter = useHiddenAfter(id);
    const { answer, failed, retry } = useChatProfile(id);
    const pins = usePins(id);
    const { isOpen, toggle } = useShowAll();
    const all = isOpen(`chat:${id}:members`);

    // The row of the chat list says most of it at once.
    const known = useMemo(() => (row ? readChatProfile(row) : null), [row]);
    const profile = answer === "gone" ? null : (answer ?? known);
    // Of a direct chat there is only the other person.
    const listed = !!profile && profile.kind !== ChatKind.direct;
    const settled = !!profile && (!listed || !!profile.members || failed);
    useEffect(() => {
        if (settled) onReady?.();
    }, [settled, onReady]);
    useTestPress(
        "chat-profile-all",
        settled ? () => (all ? undefined : toggle(`chat:${id}:members`)) : null
    );

    const { busy, leave, remove } = useLeaving();
    // The owner hands the group on first, which is a row of its own.
    const how = profile && leaving(profile, me);
    const leaves = how === "owner" ? null : how;
    useTestPress(
        "chat-profile-leave",
        profile && leaves ? () => leave({ id, kind: profile.kind }, leaves) : null
    );
    const manage = useManagingChat(id, profile?.title ?? "");
    const edits = !!profile && canEditGroup(profile, me);

    if (!profile) {
        return (
            <>
                <Stack.Screen options={{ title: words.title }} />
                <View style={{ flex: 1, backgroundColor: colors.grouped }}>
                    <EmptyPlace>
                        {answer === "gone" ? (
                            <Message
                                icon="bubble.left.and.bubble.right"
                                title={t.chat.gone.title}
                                body={t.chat.gone.body}
                            />
                        ) : failed ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.chat.failed.title}
                                body={t.chat.target.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <ActivityIndicator accessibilityLabel={t.loading} />
                        )}
                    </EmptyPlace>
                </View>
            </>
        );
    }

    const { kind, partner, projectId, archived } = profile;
    const direct = kind === ChatKind.direct;
    // The row knows who is in it by name, which the profile made of it does not say.
    const name =
        answer === null && row
            ? chatName(row, me, t.chats.row)
            : profileName(profile, me, t.chats.row);
    const there = !!partner && online.has(partner.userId);
    const muted = !!list?.muted.has(id);
    const pinned = !!list?.pinned.has(id);
    const members = (listed && profile.members) || NOBODY;
    // One that is out of the list already is only opened from a search.
    const removable = !!row && (direct || kind === ChatKind.people);
    const adds = canAddPeople(profile, me);
    const full = roomFor(profile) === 0;
    const shown = firstOf(members, all);
    /** The card ends with the row that shows the rest, and closes it again. */
    const long = firstOf(members, false).length < members.length;
    const line = profile.hostTeam
        ? format(words.shared, { team: profile.hostTeam })
        : profile.external
          ? words.external
          : profile.isPrivate && kind === ChatKind.group
            ? t.project.private
            : there
              ? t.chats.row.online
              : null;
    // A chat of several people has no roles, only somebody who started it. What a person may do
    // in a project is on the project's page, not in its chat.
    const roleOf = (member: ChatMember) =>
        kind === ChatKind.project
            ? null
            : member.userId === profile.ownerId
              ? kind === ChatKind.people
                  ? words.creator
                  : t.project.roles.owner
              : kind === ChatKind.people
                ? null
                : t.project.roles[manage.wanted[member.userId] ?? member.role ?? "viewer"];

    const own = words.manage;
    const named = (member: ChatMember) => ({ ...member, name: member.name || t.chat.someone });
    const heirs = members.filter((one) => one.userId !== me).map(named);
    const owned: Row[] = [
        ...ownerRows({
            t,
            own,
            manage,
            heirs,
            gives: canGiveAway(profile, me),
            archives: canArchive(profile, me),
            archived,
        }),
        ...(canArchive(profile, me)
            ? [
                  {
                      icon: "trash" as const,
                      text: own.delete.open,
                      color: "danger" as const,
                      onPress: manage.remove,
                  },
              ]
            : []),
    ];

    /** Where the page leads. */
    const places: Row[] = [
        // A server that does not know pins has none to show.
        ...(pins
            ? [
                  {
                      icon: "pin.square" as const,
                      text: t.pinned.title,
                      value: pins.list.length ? String(pins.list.length) : undefined,
                      onPress: () => router.push(`/chat/${id}/pinned`),
                  },
              ]
            : []),
        // Where one also blocks or reports them.
        ...(partner
            ? [
                  {
                      icon: "person.crop.circle" as const,
                      text: t.person.title,
                      onPress: () => openPerson(partner.userId, name),
                  },
              ]
            : []),
        ...(projectId === null
            ? []
            : [
                  {
                      icon: icons.task,
                      text: t.project.about,
                      onPress: () => router.push(`/project/${projectId}/profile`),
                  },
              ]),
    ];
    const head = (
        <View style={{ gap: spacing.md, paddingBottom: listed ? 0 : spacing.md }}>
            {failed || offline ? (
                <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                    <Pill grouped icon="wifi.slash" text={t.project.old} />
                </View>
            ) : null}
            <ProfileHead
                picture={
                    <Avatar
                        name={name}
                        kind={direct ? "person" : kind === ChatKind.project ? "project" : "group"}
                        size={HEAD_PICTURE}
                        online={there}
                        userId={partner?.userId}
                        path={partner ? partner.picture : profile.picture}
                    />
                }
                name={name}
                icon={line === t.project.private ? "lock.fill" : undefined}
                line={line}
            />
            {archived ? (
                <ActionRow
                    place={ONLY}
                    icon="archivebox"
                    text={projectId === null ? words.archived.title : words.archived.project}
                    detail={words.archived.body}
                />
            ) : null}
            {hiddenAfter ? (
                <ActionRow
                    place={ONLY}
                    icon="clock.arrow.circlepath"
                    text={format(words.hidden, { days: hiddenAfter })}
                />
            ) : null}
            {profile.description ? (
                <CardRow {...ONLY} style={{ paddingVertical: 11 }}>
                    <ThemedText selectable>{profile.description}</ThemedText>
                </CardRow>
            ) : null}
            {/* An archived chat is in no list and sends nothing. */}
            {archived ? null : (
                <View>
                    <ActionRow
                        place={{ first: true, last: false }}
                        icon={muted ? "speaker.slash" : "speaker.wave.2"}
                        text={words.mute}
                        on={muted}
                        onPress={() => act({ id, kind }, muted ? "unmute" : "mute", name)}
                    />
                    <ActionRow
                        place={{ first: false, last: true }}
                        icon="pin"
                        text={words.pin}
                        on={pinned}
                        onPress={() => act({ id, kind }, pinned ? "unpin" : "pin", name)}
                    />
                </View>
            )}
            {places.length ? (
                <View>
                    {places.map((place, index) => (
                        <ActionRow
                            key={place.text}
                            {...place}
                            place={placeOf(index, places.length)}
                            opens
                        />
                    ))}
                </View>
            ) : null}
            {listed ? (
                // The heading brings its own room, as on the pages of a project and a team.
                <View style={{ marginTop: -spacing.md }}>
                    <Heading text={t.project.members} count={profile.members?.length ?? 0} />
                    {adds ? (
                        <ActionRow
                            place={{ first: true, last: false }}
                            icon="person.badge.plus"
                            text={
                                full
                                    ? format(words.add.full, { max: MOST_PEOPLE })
                                    : words.add.title
                            }
                            color={full ? "text" : "accentText"}
                            onPress={
                                full ? undefined : () => router.push(`/add-people?chat=${id}`)
                            }
                        />
                    ) : null}
                </View>
            ) : null}
        </View>
    );

    const foot = (
        <View
            style={{
                gap: spacing.md,
                // What follows the last person is a card of its own; "Show all" is in theirs.
                paddingTop: shown.length > 0 && !long ? spacing.md : 0,
                paddingBottom: spacing.lg,
            }}
        >
            {long ? (
                <ShowMoreRow
                    count={members.length}
                    list={t.project.members}
                    open={all}
                    first={false}
                    last
                    onPress={() => toggle(`chat:${id}:members`)}
                />
            ) : listed && !profile.members ? (
                failed ? (
                    <View style={{ alignItems: "center", gap: spacing.sm, padding: spacing.md }}>
                        <ThemedText variant="secondary">{words.membersFailed}</ThemedText>
                        <Button title={t.error.retry} onPress={retry} />
                    </View>
                ) : (
                    <ActivityIndicator
                        accessibilityLabel={words.loadingMembers}
                        style={{ padding: spacing.md }}
                    />
                )
            ) : null}
            {listed && kind !== ChatKind.project && profile.created ? (
                <DetailRow
                    place={ONLY}
                    name={t.project.created}
                    // It may be years back, so with its year.
                    value={new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                        profile.created
                    )}
                />
            ) : null}
            {owned.length ? (
                <View>
                    {owned.map((row, index) => (
                        <ActionRow key={row.text} {...row} place={placeOf(index, owned.length)} />
                    ))}
                </View>
            ) : removable || leaves ? (
                <View>
                    {removable ? (
                        <ActionRow
                            place={{ first: true, last: !leaves }}
                            icon="eye.slash"
                            text={words.remove.title}
                            detail={words.remove.body}
                            onPress={() => remove(id, name)}
                        />
                    ) : null}
                    {leaves ? (
                        <ActionRow
                            place={{ first: !removable, last: true }}
                            icon="rectangle.portrait.and.arrow.right"
                            text={kind === ChatKind.group ? words.leave.group : words.leave.chat}
                            color="danger"
                            busy={busy}
                            onPress={() => leave({ id, kind }, leaves)}
                        />
                    ) : null}
                </View>
            ) : null}
        </View>
    );

    return (
        <>
            <Stack.Screen options={{ title: words.title }} />
            {edits ? (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button onPress={() => router.push(`/edit-group?chat=${id}`)}>
                        {words.manage.edit}
                    </Stack.Toolbar.Button>
                </Stack.Toolbar>
            ) : null}
            <MovingList
                data={shown}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                style={{ backgroundColor: colors.grouped }}
                ListHeaderComponent={head}
                ListFooterComponent={foot}
                renderItem={({ item, index }) => (
                    <PersonRow
                        place={{
                            first: index === 0 && !adds,
                            last: !long && index === shown.length - 1,
                        }}
                        name={
                            item.userId === me
                                ? format(t.chats.row.self, { name: item.name })
                                : item.name || t.chat.someone
                        }
                        role={roleOf(item)}
                        userId={item.userId}
                        picture={item.picture}
                        menu={memberMenu({
                            t,
                            own,
                            manage,
                            member: named(item),
                            sets: canSetRole(profile, me, item),
                            onTakeOut: canTakeOut(profile, me, item)
                                ? () => manage.takeOut(kind, named(item))
                                : null,
                            testPress:
                                item.userId === heirs[0]?.userId ? "chat-member" : undefined,
                        })}
                        onPress={() => openPerson(item.userId, item.name)}
                    />
                )}
            />
        </>
    );
}

const ONLY = placeOf(0, 1);
