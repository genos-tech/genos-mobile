/** What somebody does from the page of a project, their own leaving included. */
import { router, useNavigation } from "expo-router";

import { rowLeaves } from "@/components/moving-list";
import { useDataState } from "@/features/data/data";
import { askRemoval } from "@/features/people/ask-removal";
import { type Member, useManaging } from "@/features/people/use-managing";
import { useMessages } from "@/i18n";
import { format } from "@shared/format";
import type { ProjectProfile } from "@shared/project-profile";

export function useManagingProject(id: number, project: ProjectProfile | null) {
    const t = useMessages();
    const words = t.project.manage;
    const state = useDataState();
    const admin = state.status === "ready" && project ? state.data.projectAdmin : null;
    const at = { id, teamId: project?.teamId ?? "" };
    const manage = useManaging(
        admin && {
            setRole: (userId, role) => admin.setRole(id, userId, role),
            giveTo: (userId) => admin.giveTo(id, userId),
            archive: (on) => admin.archive(at, on),
        },
        words
    );

    const takeOut = async (member: Member) => {
        if (!admin || !project) return;
        const { failed } = t.team.remove;
        const { userId, name } = member;
        let work = { tasks: 0, milestones: 0 };
        const read = async () => void (work = await admin.openWork(id, userId));
        if (!(await manage.run(userId, name, failed, read, true))) return;
        const who = { name, scope: project.name };
        askRemoval(
            t,
            format(t.team.remove.title, who),
            format(words.takeOut, who),
            work,
            (unassign) =>
                void manage.run(userId, name, failed, () =>
                    admin.takeOut(id, userId, unassign, rowLeaves)
                )
        );
    };

    const page = useNavigation();
    const leave = () => {
        if (!admin || !project) return;
        const said = words.leave;
        const go = async () => {
            const left = await manage.run("leave", said.open, said.failed, () => admin.leave(at));
            // To the list it was opened from. Not when the person has gone on to something else.
            if (left && page.isFocused() && router.canDismiss()) router.dismissAll();
        };
        manage.ask(
            said.title,
            project.isPrivate ? said.private : said.public,
            t.chatPage.leave.confirm,
            () => void go(),
            true
        );
    };

    return { ...manage, takeOut, leave };
}
