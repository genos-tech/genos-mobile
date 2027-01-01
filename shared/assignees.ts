/** Who a task can be given to, in two parts: those in its project, and the rest of the team. */
import type { Person } from "./mentions";
import { canAddPeople } from "./project-admin";
import type { ProjectProfile } from "./project-profile";
import type { Colleague } from "./start-chat";

export const inProject = (project: ProjectProfile, userId: string): boolean =>
    project.members.some((one) => one.userId === userId);

/** The server takes it from a member of the project's own team; a guest is none. */
export const mayAddTo = (project: ProjectProfile, me: string): boolean =>
    canAddPeople(project, me) &&
    project.members.find((one) => one.userId === me)?.role !== "guest";

export interface Assignable {
    inside: Person[];
    /** Empty while the project or the team is not known. */
    outside: Person[];
}

/**
 * `members` is who the server says a task can be given to: what is offered while the project
 * itself cannot be read. `me` comes first where they are in it.
 */
export function assignable(
    project: ProjectProfile | null,
    team: Colleague[] | null,
    members: Person[],
    me: string
): Assignable {
    const mineFirst = (people: Person[]) => [
        ...people.filter((one) => one.userId === me),
        ...people.filter((one) => one.userId !== me),
    ];
    if (!project) return { inside: mineFirst(members), outside: [] };
    const named = new Map(members.map((one) => [one.userId, one.name]));
    const inside = project.members.map(({ userId, name }) => ({
        userId,
        name: named.get(userId) ?? name,
    }));
    // The person themselves is always offered first where the server offers them.
    if (!inProject(project, me)) inside.push(...members.filter((one) => one.userId === me));
    return {
        inside: mineFirst(inside),
        outside: (team ?? [])
            .filter((one) => !one.external && one.userId !== me && !inProject(project, one.userId))
            .map(({ userId, name }) => ({ userId, name })),
    };
}
