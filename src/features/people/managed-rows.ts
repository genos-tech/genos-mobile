/** The rows of a page that its owner and editors have more on: the same for a group and a project. */
import type { ComponentProps } from "react";

import type { ActionRow, PersonRow } from "@/components/profile";
import type { Messages } from "@/i18n";
import { format } from "@shared/format";
import { MEMBER_ROLES } from "@shared/team-roles";

import type { Managing, ManagingWords, Member } from "./use-managing";

export type Row = Omit<ComponentProps<typeof ActionRow>, "place">;

/** What this person can change about somebody in it, or null for nothing. */
export function memberMenu({
    t,
    own,
    manage,
    member,
    sets,
    onTakeOut,
    testPress,
}: {
    t: Messages;
    own: ManagingWords;
    manage: Managing;
    member: Member & { role: string | null };
    /** Whether their role can be set. */
    sets: boolean;
    onTakeOut: (() => void) | null;
    testPress?: string;
}): ComponentProps<typeof PersonRow>["menu"] {
    if (!sets && !onTakeOut) return null;
    const words = t.chatPage.manage;
    return {
        label: format(words.person, { name: member.name }),
        busy: manage.busy.has(member.userId),
        testPress,
        items: [
            ...(sets
                ? MEMBER_ROLES.map((role) => ({
                      title: t.project.roles[role],
                      detail: own.roles[role],
                      chosen: role === member.role,
                      run: () => manage.setRole(member, role),
                  }))
                : []),
            ...(onTakeOut
                ? [
                      {
                          title: words.takeOut.open,
                          icon: "person.badge.minus" as const,
                          destructive: true,
                          run: onTakeOut,
                      },
                  ]
                : []),
        ],
    };
}

/** What the owner alone does with it. */
export function ownerRows({
    t,
    own,
    manage,
    heirs,
    gives,
    archives,
    archived,
}: {
    t: Messages;
    own: ManagingWords;
    manage: Managing;
    /** Who it can be given to. */
    heirs: Member[];
    gives: boolean;
    archives: boolean;
    archived: boolean;
}): Row[] {
    const { transfer } = t.chatPage.manage;
    return [
        ...(gives
            ? [
                  {
                      icon: "person.badge.key" as const,
                      text: transfer.open,
                      detail: heirs.length ? own.transfer.hint : transfer.nobody,
                      opens: heirs.length > 0,
                      busy: manage.busy.has("transfer"),
                      onPress: heirs.length ? () => manage.giveAway(heirs) : undefined,
                  },
              ]
            : []),
        ...(archives
            ? [
                  {
                      icon: archived ? ("tray.and.arrow.up" as const) : ("archivebox" as const),
                      text: archived ? own.unarchive.open : own.archive.open,
                      busy: manage.busy.has("archive"),
                      onPress: () => manage.archive(!archived),
                  },
              ]
            : []),
    ];
}
