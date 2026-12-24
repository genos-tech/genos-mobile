/** The projects this person is in. */
import type { Api } from "./api";

export interface Project {
    id: number;
    name: string;
    /** The team it belongs to, when another team shares it with this one. */
    teamId?: string;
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
