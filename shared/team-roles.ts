/** Who may do what in a team: the same rules as in the web app. The server decides. */
import type { TeamPerson } from "./profile-pictures";
import type { Team } from "./teams";

/** What a person can be given. A team has one owner, who gives it away on the web. */
export type MemberRole = "editor" | "viewer";
export type TeamRole = "owner" | MemberRole;

export const MEMBER_ROLES: MemberRole[] = ["editor", "viewer"];

/** The list of people does not say who the owner is: they stand there as a viewer. */
export const roleIn = (
    team: Pick<Team, "ownerId">,
    person: Pick<TeamPerson, "userId" | "memberRole">
): TeamRole =>
    team.ownerId === person.userId
        ? "owner"
        : person.memberRole === "editor"
          ? "editor"
          : "viewer";

/** Its name and picture, inviting people, and what the others may do. */
export const mayManage = (role: TeamRole | null): boolean => role === "owner" || role === "editor";

/** The owner removes everyone else, an editor only viewers. */
export const mayRemove = (role: TeamRole | null, target: TeamRole): boolean =>
    (role === "owner" && target !== "owner") || (role === "editor" && target === "viewer");
