/** What an owner or an editor of the team can change about somebody in it. */
import { useState } from "react";
import { Alert, View } from "react-native";

import { MenuRow } from "@/components/menu-row";
import { ActionRow } from "@/components/profile";
import { placeOf } from "@/components/rows";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { spacing } from "@/theme";
import { format } from "@shared/format";
import type { TeamPerson } from "@shared/profile-pictures";
import { mayManage, mayRemove, MEMBER_ROLES, type MemberRole, roleIn } from "@shared/team-roles";

import { Problem } from "./problem";
import { useSaving } from "./use-my-profile";
import { useMyRole, useTeam } from "./use-people";

export function MemberAdmin({
    person,
    me,
    onRemove,
    onRemoved,
}: {
    person: TeamPerson;
    me: string;
    /** Their page stays as it is while it closes. */
    onRemove: () => void;
    onRemoved: () => void;
}) {
    const t = useMessages();
    const words = t.team;
    const data = useDataState();
    const admin = data.status === "ready" ? data.data.teamAdmin : null;
    const { team } = useTeam();
    const mine = useMyRole(team, me);
    const role = useSaving({ ...words, title: person.name, failed: words.roleFailed });
    const removal = useSaving({ ...words, title: person.name, failed: words.remove.failed });
    const [wanted, setWanted] = useState<MemberRole | null>(null);
    if (!admin || !team || person.team || person.userId === me || !mayManage(mine)) return null;
    const now = roleIn(team, person);
    if (now === "owner") return null;

    const setRole = (next: MemberRole) => {
        if (next === now) return;
        removal.clear();
        setWanted(next);
        void role
            .run(() => admin.setRole(person.userId, next), haptics.success)
            .finally(() => setWanted(null));
    };
    const remove = (unassign: boolean) => {
        onRemove();
        void removal.run(
            () => admin.remove(person.userId, unassign),
            () => {
                haptics.success();
                onRemoved();
            }
        );
    };
    const askToRemove = () => {
        role.clear();
        let work = { tasks: 0, milestones: 0 };
        void removal.run(
            async () => {
                work = await admin.openWork(person.userId);
            },
            () => {
                const who = { name: person.name, scope: team.name };
                const some = work.tasks + work.milestones > 0;
                Alert.alert(
                    format(words.remove.title, who),
                    [
                        format(words.remove.body, who),
                        some && format(words.remove.work, { ...work }),
                    ]
                        .filter(Boolean)
                        .join("\n\n"),
                    [
                        ...(some
                            ? [
                                  {
                                      text: words.remove.unassign,
                                      style: "destructive" as const,
                                      onPress: () => remove(true),
                                  },
                              ]
                            : []),
                        {
                            text: some ? words.remove.keepWork : words.remove.remove,
                            style: "destructive",
                            onPress: () => remove(false),
                        },
                        { text: t.chat.cancel, style: "cancel" },
                    ]
                );
            }
        );
    };
    const removable = mayRemove(mine, now);
    const rows = removable ? 2 : 1;
    return (
        <View style={{ gap: spacing.sm }}>
            <View>
                <MenuRow
                    place={placeOf(0, rows)}
                    name={words.role}
                    value={t.project.roles[wanted ?? now]}
                    items={MEMBER_ROLES.map((one) => ({
                        title: t.project.roles[one],
                        detail: words.roles[one],
                        chosen: one === now,
                        run: () => setRole(one),
                    }))}
                    busy={role.busy}
                    disabled={removal.busy}
                    testPress="member-role"
                />
                {removable ? (
                    <ActionRow
                        place={placeOf(1, rows)}
                        icon="person.badge.minus"
                        text={words.remove.open}
                        color="danger"
                        busy={removal.busy}
                        onPress={role.busy ? undefined : askToRemove}
                    />
                ) : null}
            </View>
            <Problem text={role.problem ?? removal.problem} />
        </View>
    );
}
