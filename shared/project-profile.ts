/**
 * What a project is and who is in it. The device keeps what was last seen, so the page also opens
 * without a network. The server's answer holds much more about each member, such as where they
 * are and how to write to them: only what the page shows is taken and kept.
 */
import { type Api, ApiError } from "./api";

export interface ProjectProfile {
    /** The team that owns it. */
    teamId: string;
    /** Whether that is not the team this person looks at it from. */
    external: boolean;
    name: string;
    picture: string;
    code: string;
    isPrivate: boolean;
    isHidden: boolean;
    /** Null when the server does not say it, as an older one. */
    archived: boolean | null;
    /** 1 is Monday. */
    workingDays: number[];
    created: number | null;
    /** The owner first, then by name, as the server has them. */
    members: ProfileMember[];
    labels: { id: number; name: string }[];
}

export interface ProfileMember {
    userId: string;
    name: string;
    picture: string;
    role: "owner" | "editor" | "viewer" | "guest";
    /** Their team, when it is not the project's. */
    team: string;
}

export interface ProjectProfileStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** "gone": it is deleted, or this person is no longer in it. */
export type ProfileAnswer = ProjectProfile | "gone";

type Raw = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rowsOf = (value: unknown): Raw[] =>
    Array.isArray(value)
        ? value.filter((row): row is Raw => !!row && typeof row === "object")
        : [];

/** Monday to Friday, when the project says nothing. */
const WEEK = [1, 2, 3, 4, 5];

export function readProfile(answer: Raw, teamId: string): ProjectProfile {
    const days = Array.isArray(answer.workingDays)
        ? answer.workingDays.filter((day): day is number => [1, 2, 3, 4, 5, 6, 7].includes(day))
        : [];
    const members = rowsOf(answer.projectMembers).flatMap((row): ProfileMember | [] => {
        const userId = text(row.userId);
        if (!userId) return [];
        return {
            userId,
            name: text(row.userName),
            picture: text(row.avatarImgPath),
            // No member row says "owner": the project does.
            role:
                userId === answer.ownerUserId
                    ? "owner"
                    : row.memberRole === "editor" || row.memberRole === "guest"
                      ? row.memberRole
                      : "viewer",
            team: row.teamId === answer.teamId ? "" : text(row.teamName),
        };
    });
    const owner = text(answer.teamId) || teamId;
    return {
        teamId: owner,
        external: owner !== teamId,
        name: text(answer.projectName),
        picture: text(answer.profileImagePath),
        code: text(answer.code),
        isPrivate: answer.isPrivate === true,
        isHidden: answer.isHidden === true,
        archived: typeof answer.archived === "boolean" ? answer.archived : null,
        workingDays: days.length ? [...days].sort((a, b) => a - b) : WEEK,
        created: Date.parse(text(answer.tsCreatedAt)) || null,
        members: [
            ...members.filter((one) => one.role === "owner"),
            ...members.filter((one) => one.role !== "owner"),
        ],
        labels: rowsOf(answer.projectLabels).flatMap((row) =>
            typeof row.labelId === "number" && text(row.name)
                ? { id: row.labelId, name: text(row.name) }
                : []
        ),
    };
}

export type ProjectProfiles = ReturnType<typeof createProjectProfiles>;

export function createProjectProfiles(options: {
    store: ProjectProfileStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
}) {
    const { store, api, teamId } = options;
    const keyOf = (id: number) => `project-profile:${id}`;
    const listeners = new Set<(id: number, answer?: ProfileAnswer) => void>();
    /** What an earlier version of the app did not keep. */
    const unsaid = { teamId, external: false, picture: "", isHidden: false, archived: null };

    /** Null in a build with no servers; fails as any request does. */
    async function load(id: number): Promise<ProfileAnswer | null> {
        if (!api) return null;
        let profile: ProjectProfile;
        try {
            const answer = await api.get<Raw | null>("/api/v2/project/profile/", {
                team_id: teamId,
                project_id: String(id),
            });
            if (!answer || typeof answer.projectId !== "number") throw new ApiError("server");
            profile = readProfile(answer, teamId);
        } catch (error) {
            // Only the server's own no, not one from something between the app and it.
            const refused =
                error instanceof ApiError &&
                error.fromApi &&
                (error.kind === "not-found" || error.kind === "forbidden");
            if (!refused) throw error;
            // What this person may no longer see is not kept.
            await store.setMark(keyOf(id), "null");
            return "gone";
        }
        await store.setMark(keyOf(id), JSON.stringify(profile));
        return profile;
    }

    return {
        /** Called with the answer when it was read again already. */
        onChange(listener: (id: number, answer?: ProfileAnswer) => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What was kept the last time it was read. */
        async kept(id: number): Promise<ProjectProfile | null> {
            const kept = JSON.parse((await store.mark(keyOf(id))) ?? "null") as object | null;
            return kept && ({ ...unsaid, ...kept } as ProjectProfile);
        },

        load,

        /** After a change made here. Every page that shows the project gets what the server says. */
        async reread(id: number): Promise<void> {
            const answer = await load(id).catch(() => undefined);
            // Not reached: a page that shows it asks by itself, and says so.
            if (answer !== null) listeners.forEach((listener) => listener(id, answer));
        },
    };
}
