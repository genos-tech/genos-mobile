/**
 * Giving a task to somebody who is not in its project: it is said, and adding them is asked
 * first. Nobody is added or given a task without a yes.
 */
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useProjectProfile } from "@/features/projects/use-project-profile";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import type { Person } from "@shared/mentions";
import { inProject, mayAddTo } from "@shared/assignees";
import type { ProjectProfile } from "@shared/project-profile";
import type { TaskPage } from "@shared/task-server";

import { useTasks } from "./use-tasks";

export function useOutsiders(me: string) {
    const t = useMessages();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    return {
        /** The project and the team. What cannot be read is null. */
        async read(projectId: number) {
            const profiles = data?.projectProfiles;
            const [answer, team] = await Promise.all([
                profiles?.load(projectId).catch(() => null) ?? null,
                data?.starter?.people().catch(() => null) ?? null,
            ]);
            const project: ProjectProfile | null =
                answer === "gone"
                    ? null
                    : (answer ?? (await profiles?.kept(projectId).catch(() => null)) ?? null);
            return { project, team };
        },

        /** `assign` runs once they are in it. Without it they are only added. */
        ask(projectId: number, project: ProjectProfile, person: Person, assign?: () => void) {
            const words = t.outsider;
            const values = { name: person.name, project: project.name };
            if (!mayAddTo(project, me)) {
                return Alert.alert(format(words.cannotTitle, values), words.cannotBody);
            }
            const add = async () => {
                const outcome = await working("adding", async () =>
                    data?.projectAdmin
                        .add({ id: projectId, teamId: project.teamId, name: project.name }, [
                            person,
                        ])
                        .catch(() => "refused" as const)
                );
                if (outcome !== "done") {
                    // "Refused" is also what somebody already added gets.
                    const now = await data?.projectProfiles?.load(projectId).catch(() => null);
                    if (!now || now === "gone" || !inProject(now, person.userId)) {
                        return Alert.alert(words.failedTitle, words.failed);
                    }
                }
                haptics.success();
                assign?.();
            };
            Alert.alert(
                format(assign ? words.addAndAssignTitle : words.addTitle, values),
                words.addBody,
                [
                    { text: words.cancel, style: "cancel" },
                    {
                        text: assign ? words.addAndAssign : words.add,
                        isPreferred: true,
                        onPress: () => void add(),
                    },
                ]
            );
        },
    };
}

/** The one the task is given to, when they are not in its project. Null also while unknown. */
export function useOutsideAssignee(task: TaskPage["task"]) {
    const person = task.assignee;
    const { projectId } = task;
    const { answer } = useProjectProfile(person ? projectId : null);
    const me = useTasks()?.me ?? "";
    const { ask } = useOutsiders(me);
    if (!person || projectId === null || !answer || answer === "gone") return null;
    if (inProject(answer, person.userId)) return null;
    return { mayAdd: mayAddTo(answer, me), add: () => ask(projectId, answer, person) };
}
