/** The projects this person is in. */
import type { Api } from "./api";
import type { Person } from "./mentions";

export interface Project {
    id: number;
    name: string;
    /** The team it belongs to, when another team shares it with this one. */
    teamId?: string;
    /** Its unfinished tasks, and those of them past their date. Only on the list of projects,
     *  and not from an older server. */
    open?: number;
    late?: number;
}

export async function myProjects(api: Api, teamId: string, userId: string): Promise<Project[]> {
    const answer = await api.get<unknown>("/api/v2/project/projects/", {
        team_id: teamId,
        attendee_id: userId,
    });
    if (!Array.isArray(answer)) throw new Error("not a list of projects");
    return answer.flatMap((row: Record<string, unknown> | null) =>
        typeof row?.projectId === "number" && row.isJoined === true && !row.archived
            ? [
                  {
                      id: row.projectId,
                      name: String(row.projectName ?? ""),
                      // A project another team shares belongs to that team.
                      ...(typeof row.hostTeamId === "string" && { teamId: row.hostTeamId }),
                  },
              ]
            : []
    );
}

/** The projects with how much is open in each. A server that does not know the counts, or cannot
 *  give them now, is no reason not to list the projects. */
export async function withTaskCounts(
    api: Api,
    teamId: string,
    projects: Promise<Project[]>
): Promise<Project[]> {
    const [list, answer] = await Promise.all([
        projects,
        api
            .get<{ counts?: unknown } | null>("/api/v2/project/task-counts/", { team_id: teamId })
            .catch(() => null),
    ]);
    const counts = answer?.counts;
    const byId = new Map(
        (Array.isArray(counts) ? counts : []).map((row: Record<string, unknown> | null) => [
            row?.projectId,
            row,
        ])
    );
    return list.map((project) => {
        const { open, late } = byId.get(project.id) ?? {};
        return typeof open === "number" && typeof late === "number"
            ? { ...project, open, late }
            : project;
    });
}

/** Who a task in this project can be given to. */
export async function projectPeople(api: Api, projectId: number): Promise<Person[]> {
    const answer = await api.get<{ project_members?: unknown } | null>(
        "/api/v2/project/members/",
        { project_id: String(projectId) }
    );
    const members = answer?.project_members;
    return (Array.isArray(members) ? members : []).flatMap(
        (row: Record<string, unknown> | null) =>
            typeof row?.attendee__id === "string"
                ? [{ userId: row.attendee__id, name: String(row.attendee__username ?? "") }]
                : []
    );
}
