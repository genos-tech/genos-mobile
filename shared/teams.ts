/** The teams a person can open. */
import { type Api, ApiError } from "./api";

export interface Team {
    id: string;
    name: string;
    /** They reach this team through a shared project or chat and are no member of it. */
    guest: boolean;
    /** Where its picture is, or "". */
    picture: string;
    ownerId: string;
    created: number | null;
}

export async function myTeams(api: Api): Promise<Team[]> {
    const answer = await api.get<unknown>("/api/v2/team/getMyTeams/");
    if (!Array.isArray(answer)) throw new ApiError("server");
    return answer.flatMap((row: Record<string, unknown> | null) =>
        typeof row?.teamId === "string"
            ? [
                  {
                      id: row.teamId,
                      name: String(row.teamName ?? ""),
                      guest: row.isGuest === true,
                      picture: typeof row.teamImgPath === "string" ? row.teamImgPath : "",
                      ownerId: String(row.teamOwnerId ?? ""),
                      created: Date.parse(String(row.tsCreatedAt)) || null,
                  },
              ]
            : []
    );
}
