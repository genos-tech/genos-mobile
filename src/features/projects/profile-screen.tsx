/** What a project is, who is in it, and what this person can change about it. */
import { router, Stack } from "expo-router";
import { useEffect } from "react";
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
    PERSON_PICTURE,
} from "@/components/profile";
import { placeOf } from "@/components/rows";
import { ShowMoreRow, useShowAll } from "@/components/show-more-row";
import { memberMenu, ownerRows, type Row } from "@/features/people/managed-rows";
import { openPerson } from "@/features/people/open-person";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { colors, icons, spacing } from "@/theme";
import { format } from "@shared/format";
import {
    canAddPeople,
    canArchive,
    canEditProject,
    canGiveAway,
    canLeave,
    canSetRole,
    canTakeOut,
} from "@shared/project-admin";
import type { ProfileMember } from "@shared/project-profile";

import { useManagingProject } from "./use-managing";
import { useProjectProfile } from "./use-project-profile";
import { weekday } from "./weekdays";

const keyOf = (member: ProfileMember) => member.userId;

export function ProjectProfileScreen({ id, onReady }: { id: number; onReady?: () => void }) {
    const t = useMessages();
    const own = t.project.manage;
    const language = useLanguage();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const { answer, failed, retry } = useProjectProfile(id);
    const profile = answer === "gone" ? null : answer;
    const manage = useManagingProject(id, profile);
    const { isOpen, toggle } = useShowAll();
    const all = isOpen(`project:${id}:members`);

    useEffect(() => {
        if (profile) onReady?.();
    }, [profile, onReady]);

    if (!profile) {
        return (
            <>
                <Stack.Screen options={{ title: t.project.title }} />
                <View style={{ flex: 1, backgroundColor: colors.grouped }}>
                    <EmptyPlace>
                        {answer === "gone" ? (
                            <Message
                                icon={icons.task}
                                title={t.tasks.projectGone.title}
                                body={t.tasks.projectGone.body}
                            />
                        ) : failed ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.tasks.failed.title}
                                body={t.tasks.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <ActivityIndicator accessibilityLabel={t.project.loading} />
                        )}
                    </EmptyPlace>
                </View>
            </>
        );
    }

    const members = profile.members;
    const named = (member: ProfileMember) => ({ ...member, name: member.name || t.chat.someone });
    const heirs = members.filter((one) => one.userId !== me).map(named);
    const shown = firstOf(members, all);
    /** The card ends with the row that shows the rest, and closes it again. */
    const long = firstOf(members, false).length < members.length;
    const adds = canAddPeople(profile, me);
    const details = [
        profile.code && { name: t.project.code, value: profile.code },
        {
            name: t.project.workingDays,
            value: profile.workingDays
                .map((day) => weekday(day, language, "short"))
                .join(t.project.between),
        },
        profile.created && {
            name: t.project.created,
            // It may be years back, so with its year.
            value: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                profile.created
            ),
        },
        profile.labels.length && {
            name: t.project.tags,
            value: profile.labels.map((one) => one.name).join(t.project.between),
        },
    ].filter((one) => !!one);
    const last: Row[] = [
        ...ownerRows({
            t,
            own,
            manage,
            heirs,
            gives: canGiveAway(profile, me),
            archives: canArchive(profile, me),
            archived: !!profile.archived,
        }),
        ...(canLeave(profile, me)
            ? [
                  {
                      icon: "rectangle.portrait.and.arrow.right" as const,
                      text: own.leave.open,
                      color: "danger" as const,
                      busy: manage.busy.has("leave"),
                      onPress: manage.leave,
                  },
              ]
            : []),
    ];

    const head = (
        <View style={{ gap: spacing.md }}>
            {failed ? (
                <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                    <Pill grouped icon="wifi.slash" text={t.project.old} />
                </View>
            ) : null}
            <ProfileHead
                picture={
                    <Avatar
                        name={profile.name}
                        kind="project"
                        size={HEAD_PICTURE}
                        projectId={id}
                        path={profile.picture}
                    />
                }
                name={profile.name}
                icon="lock.fill"
                line={profile.isPrivate ? t.project.private : null}
            />
            {profile.archived ? (
                <ActionRow
                    place={placeOf(0, 1)}
                    icon="archivebox"
                    text={t.chatPage.archived.project}
                    detail={own.archived}
                />
            ) : null}
            <View>
                <Heading text={t.project.members} count={members.length} />
                {adds ? (
                    <ActionRow
                        place={{ first: true, last: false }}
                        icon="person.badge.plus"
                        iconRoom={PERSON_PICTURE}
                        text={t.chatPage.add.title}
                        color="accentText"
                        onPress={() => router.push(`/add-people?project=${id}`)}
                    />
                ) : null}
            </View>
        </View>
    );
    const foot = (
        <View style={{ paddingBottom: spacing.lg }}>
            {long ? (
                <ShowMoreRow
                    count={members.length}
                    list={t.project.members}
                    open={all}
                    first={false}
                    last
                    onPress={() => toggle(`project:${id}:members`)}
                />
            ) : null}
            <Heading text={t.project.details} count={0} />
            {details.map((detail, index) => (
                <DetailRow key={detail.name} place={placeOf(index, details.length)} {...detail} />
            ))}
            {last.length ? (
                <View style={{ paddingTop: spacing.md }}>
                    {last.map((row, index) => (
                        <ActionRow key={row.text} {...row} place={placeOf(index, last.length)} />
                    ))}
                </View>
            ) : null}
        </View>
    );

    return (
        <>
            <Stack.Screen options={{ title: t.project.title }} />
            {canEditProject(profile, me) ? (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button
                        onPress={() => router.push(`/edit-project?project=${id}`)}
                    >
                        {t.chatPage.manage.edit}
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
                        role={t.project.roles[manage.wanted[item.userId] ?? item.role]}
                        detail={item.team ? format(t.project.from, { team: item.team }) : null}
                        userId={item.userId}
                        picture={item.picture}
                        menu={memberMenu({
                            t,
                            own,
                            manage,
                            member: named(item),
                            sets: canSetRole(profile, me, item),
                            onTakeOut: canTakeOut(profile, me, item)
                                ? () => void manage.takeOut(named(item))
                                : null,
                            testPress:
                                item.userId === heirs[0]?.userId ? "project-member" : undefined,
                        })}
                        onPress={() => openPerson(item.userId, item.name)}
                    />
                )}
            />
        </>
    );
}
