/**
 * Changing a project from its page: who may do what, as in the web app, and the requests for it.
 * The server decides.
 */
import { andReread } from "./and-reread";
import { ApiError, type FileApi } from "./api";
import type { FormFile } from "./form-body";
import type { Person } from "./mentions";
import type { ProfileMember, ProjectProfile } from "./project-profile";
import type { OpenWork } from "./team-admin";
import { mayManage, mayRemove, type MemberRole, type TeamRole } from "./team-roles";

/** As much as the server takes. */
export const LONGEST_NAME = 120;
export const LONGEST_CODE = 6;

/** A code as the server keeps it, or null for one that it refuses. */
export function readCode(typed: string): string | null {
    const code = typed.trim().toUpperCase();
    return /^[A-Z][A-Z0-9]{1,5}$/.test(code) ? code : null;
}

type Known = Pick<ProjectProfile, "members" | "archived" | "external">;
type Listed = Pick<ProfileMember, "userId" | "role">;

/** A guest may do no more in it than a viewer. */
const rank = (role: ProfileMember["role"]): TeamRole => (role === "guest" ? "viewer" : role);

function myRole({ members }: Known, userId: string): TeamRole | null {
    const mine = members.find((one) => one.userId === userId);
    return mine ? rank(mine.role) : null;
}
const isOwner = (project: Known, userId: string) => myRole(project, userId) === "owner";

/** Its picture, name, code and working days. */
export const canEditProject = (project: Known, userId: string): boolean =>
    !project.archived && mayManage(myRole(project, userId));

/** Who can find it. */
export const canSetPrivacy = (project: Known, userId: string): boolean =>
    !project.archived && isOwner(project, userId);

/** The owner gives the project away instead, and nobody changes what they are themselves. */
export const canSetRole = (project: Known, userId: string, target: Listed): boolean =>
    mayManage(myRole(project, userId)) && target.userId !== userId && target.role !== "owner";

/** Oneself is leaving, not this. */
export const canTakeOut = (project: Known, userId: string, target: Listed): boolean =>
    target.userId !== userId && mayRemove(myRole(project, userId), rank(target.role));

/** Everyone in it, but what another team shares is staffed by that team. */
export const canAddPeople = (project: Known, userId: string): boolean =>
    !project.archived && !project.external && myRole(project, userId) !== null;

export const canGiveAway = isOwner;

/** Also putting it back. Not where the server does not say which of the two it would be. */
export const canArchive = (project: Known, userId: string): boolean =>
    project.archived !== null && isOwner(project, userId);

/** The owner hands it on first. */
export const canLeave = (project: Known, userId: string): boolean => {
    const mine = myRole(project, userId);
    return mine !== null && mine !== "owner";
};

export interface ProjectChanges {
    name?: string;
    code?: string;
    /** 1 is Monday. At least one. */
    workingDays?: number[];
    isPrivate?: boolean;
    isHidden?: boolean;
}

/**
 * "some": the others are still to be added. "offline": nobody was, for want of a connection.
 * "unsure": nobody knows whether they were.
 */
export type AddedPeople = "done" | "some" | "offline" | "refused" | "unsure";

/** `teamId`: the team that owns it, by which alone the server finds it. */
type Project = { id: number; teamId: string };

export type ProjectAdmin = ReturnType<typeof createProjectAdmin>;

export function createProjectAdmin(options: {
    /** Null in a build with no servers: nothing is changed then. */
    api: FileApi | null;
    userId: string;
    /**
     * Something in it may be different now, also after a request that got no answer. It never
     * fails, and what is shown is new when it is over. `inLists`: also what the lists show of it.
     */
    changed: (projectId: number, inLists?: boolean) => Promise<void>;
    /** Shows the others the new name at once. */
    renamed: (projectId: number, name: string) => void;
    /** The ids of those who are in it now, as the server says. */
    read: (projectId: number) => Promise<string[]>;
    /** Its working days, as the server says. Null: it could not be asked. */
    days: (projectId: number) => Promise<number[] | null>;
    /** Tells people in their inbox that they were added. */
    tell: (project: { id: number; name: string }, people: Person[]) => void;
}) {
    const { api, userId, changed, renamed, read, days, tell } = options;

    /** Only what the person ticked and unticked, on the days the server has now. */
    async function daysNow(projectId: number, was: number[], want: number[]): Promise<number[]> {
        const theirs = await days(projectId);
        if (!theirs) throw new ApiError("offline");
        const next = new Set(theirs);
        was.filter((day) => !want.includes(day)).forEach((day) => next.delete(day));
        want.filter((day) => !was.includes(day)).forEach((day) => next.add(day));
        // One always stays: what the person saw, if nothing else is left.
        return next.size ? [...next].sort((a, b) => a - b) : want;
    }

    const after = (projectId: number, change: () => Promise<unknown>, inLists?: boolean) =>
        andReread(change, () => changed(projectId, inLists));

    return {
        /** All of them or none. Only what is different is sent. */
        edit: (projectId: number, changes: ProjectChanges, daysWas?: number[]) =>
            after(
                projectId,
                async () => {
                    const workingDays =
                        changes.workingDays && daysWas
                            ? await daysNow(projectId, daysWas, changes.workingDays)
                            : changes.workingDays;
                    await api?.put("/api/v2/project/", {
                        project_id: projectId,
                        project_name: changes.name,
                        code: changes.code,
                        working_days: workingDays,
                        is_private: changes.isPrivate,
                        is_hidden: changes.isHidden,
                    });
                    if (changes.name !== undefined) renamed(projectId, changes.name);
                },
                true
            ),

        savePicture: (projectId: number, file: Omit<FormFile, "field">) =>
            after(
                projectId,
                async () =>
                    api?.putFile(
                        "/api/v2/project/profile/image/",
                        { ...file, field: "profile_image" },
                        { project_id: String(projectId) }
                    ),
                true
            ),

        setRole: (projectId: number, person: string, role: MemberRole) =>
            after(projectId, async () =>
                api?.put("/api/v2/project/member-role/", {
                    project_id: projectId,
                    user_id: person,
                    member_role: role,
                })
            ),

        /** What is still to do in it and in their name. */
        async openWork(projectId: number, person: string): Promise<OpenWork> {
            if (!api) return { tasks: 3, milestones: 1 };
            const answer = await api.get<{ openWork?: Partial<OpenWork> }>(
                "/api/v2/project/member/remove/",
                { project_id: String(projectId), user_id: person }
            );
            return {
                tasks: Number(answer?.openWork?.tasks) || 0,
                milestones: Number(answer?.openWork?.milestones) || 0,
            };
        },

        /** `onOut`: right before the lists that show them change. */
        takeOut: (projectId: number, person: string, unassign: boolean, onOut?: () => void) =>
            after(projectId, async () => {
                await api?.post("/api/v2/project/member/remove/", {
                    project_id: projectId,
                    user_id: person,
                    unassign_open_tasks: unassign,
                });
                onOut?.();
            }),

        /** One after the other, as the server takes them. */
        async add(project: Project & { name: string }, people: Person[]): Promise<AddedPeople> {
            if (!api) return "refused";
            let added: Person[] = [];
            let failed: AddedPeople = "refused";
            for (const person of people) {
                try {
                    await api.post("/api/v2/project/join/", {
                        team_id: project.teamId,
                        project_id: project.id,
                        attendee_id: person.userId,
                    });
                    added.push(person);
                } catch (error) {
                    if (!(error instanceof ApiError && error.kind === "offline")) continue;
                    // The answer was lost, which says nothing of what was done.
                    const inside = await read(project.id).catch(() => null);
                    failed = inside ? "offline" : "unsure";
                    if (inside) added = people.filter((one) => inside.includes(one.userId));
                    break;
                }
            }
            if (added.length) tell(project, added);
            await changed(project.id);
            if (added.length === people.length) return "done";
            return added.length ? "some" : failed;
        },

        /** Who had it stays in it as everyone else. */
        giveTo: (projectId: number, person: string) =>
            after(projectId, async () =>
                api?.put("/api/v2/project/", { project_id: projectId, owner_id: person })
            ),

        archive: ({ id, teamId }: Project, on: boolean) =>
            after(
                id,
                async () =>
                    api?.post(
                        `/api/v2/project/${on ? "archive" : "unarchive"}/?` +
                            `team_id=${encodeURIComponent(teamId)}&project_id=${id}`,
                        {}
                    ),
                true
            ),

        /** Then it is no longer there for this person, which its page says if it is still open. */
        async leave({ id, teamId }: Project): Promise<void> {
            await api?.post("/api/v2/project/leave/", {
                team_id: teamId,
                project_id: id,
                attendee_id: userId,
            });
            void changed(id, true);
        },
    };
}
