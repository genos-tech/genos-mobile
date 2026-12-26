/** Bringing somebody of the team into a project. */
import { useDataState } from "@/features/data/data";
import { AddPeople } from "@/features/people/add-people";
import { useMessages } from "@/i18n";

import { useProjectProfile } from "./use-project-profile";

export function AddToProjectScreen({ id, onReady }: { id: number; onReady?: () => void }) {
    const t = useMessages();
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.projectAdmin : null;
    const { answer, failed, retry } = useProjectProfile(id);
    const project = answer === "gone" ? null : answer;
    return (
        <AddPeople
            members={project?.members}
            failed={failed || answer === "gone"}
            retry={retry}
            history={t.project.manage.seen}
            add={async (people) => {
                if (!project || !admin) return "refused";
                return admin.add({ id, teamId: project.teamId, name: project.name }, people);
            }}
            onReady={onReady}
        />
    );
}
