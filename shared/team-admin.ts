/** What an owner or an editor changes in their team. */
import { ApiError, type FileApi } from "./api";
import type { FormFile } from "./form-body";
import type { ProfilePictures } from "./profile-pictures";
import type { TeamProfiles } from "./team-profile";
import type { MemberRole } from "./team-roles";

/** As many as the server takes at once. */
export const MOST_INVITES = 50;

const INVITED = [
    "sent",
    "already_invited_resent",
    "already_member",
    "invalid_email",
    "failed",
] as const;
export interface Invited {
    email: string;
    status: (typeof INVITED)[number];
}

export interface OpenWork {
    tasks: number;
    milestones: number;
}

/**
 * The addresses in what was typed or pasted: one after the other, or as a mail app copies them,
 * "Ben Okafor <ben@example.com>, …". `wrong` is what looks like none.
 */
export function readEmails(text: string): { emails: string[]; wrong: string[] } {
    const words = text
        .replace(/[^,;\n<>]*<([^<>\n]*)>/g, " $1 ")
        .split(/[\s,;、，；]+/)
        .filter(Boolean)
        .map((word) => word.toLowerCase());
    const all = [...new Set(words)];
    const looksRight = (word: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>.]+$/.test(word);
    return { emails: all.filter(looksRight), wrong: all.filter((word) => !looksRight(word)) };
}

export type TeamAdmin = ReturnType<typeof createTeamAdmin>;

export function createTeamAdmin(options: {
    /** Null in a build with no servers: a change is then on the device only. */
    api: FileApi | null;
    teamId: string;
    people: Pick<ProfilePictures, "change" | "remove">;
    teams: Pick<TeamProfiles, "change">;
}) {
    const { api, teamId, people, teams } = options;
    return {
        async rename(name: string): Promise<void> {
            await api?.put("/api/v2/team/profile/", { team_id: teamId, team_name: name });
            teams.change({ name });
        },

        async savePicture(file: Omit<FormFile, "field">): Promise<void> {
            if (!api) return;
            const answer = await api.putFile<{ profile_image_file_name?: unknown }>(
                "/api/v2/team/profile/image/",
                { ...file, field: "team_profile_image" },
                { team_id: teamId }
            );
            const picture = answer?.profile_image_file_name;
            if (typeof picture !== "string") throw new ApiError("server");
            teams.change({ picture });
        },

        /** What became of each. Each gets a mail with a link that is for them alone. */
        async invite(emails: string[]): Promise<Invited[]> {
            if (!api) return emails.map((email, at) => ({ email, status: INVITED[at % 3]! }));
            const answer = await api.post<{ results?: unknown }>("/api/v2/team/invite/", {
                team_id: teamId,
                emails,
            });
            if (!Array.isArray(answer?.results)) throw new ApiError("server");
            return answer.results.flatMap((row: { email?: unknown; status?: unknown } | null) =>
                typeof row?.email === "string"
                    ? [
                          {
                              email: row.email,
                              status: INVITED.find((one) => one === row.status) ?? "failed",
                          },
                      ]
                    : []
            );
        },

        async setRole(userId: string, role: MemberRole): Promise<void> {
            await api?.put("/api/v2/team/member-role/", {
                team_id: teamId,
                user_id: userId,
                member_role: role,
            });
            people.change(userId, { memberRole: role });
        },

        /** What is still to do and in their name. */
        async openWork(userId: string): Promise<OpenWork> {
            if (!api) return { tasks: 3, milestones: 1 };
            const answer = await api.get<{ openWork?: Partial<OpenWork> }>(
                "/api/v2/team/member/remove/",
                { team_id: teamId, user_id: userId }
            );
            return {
                tasks: Number(answer?.openWork?.tasks) || 0,
                milestones: Number(answer?.openWork?.milestones) || 0,
            };
        },

        async remove(userId: string, unassign: boolean): Promise<void> {
            await api?.post("/api/v2/team/member/remove/", {
                team_id: teamId,
                user_id: userId,
                unassign_open_tasks: unassign,
            });
            people.remove(userId);
        },
    };
}
