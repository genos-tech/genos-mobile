/**
 * The ways into a team for a person who has none yet, or wants another: a workspace of their own,
 * one they create, one they ask to be let in, or one they were invited to. The rules are
 * genos-api's, and the same as on the web.
 */
import { type Api, ApiError } from "./api";
import { GENOS_WEB_HOST } from "./links";

/** Why the server makes no workspace by itself: the person has a reason to choose. */
export type NoWorkspace = "invite" | "join_request" | "had_team" | "guest" | "demo" | "unknown";

export type Started =
    | { kind: "created"; teamId: string }
    | { kind: "refused"; reason: NoWorkspace };

export interface FoundTeam {
    id: string;
    name: string;
    /** The team's own address, so that a person can tell it from another one of that name. */
    email: string;
    picture: string;
}

/** What an invitation leads to. For a guest it is a project, and only its name is told. */
export interface Invitation {
    token: string;
    name: string;
    /** The only address it is for. */
    email: string;
}

export interface JoinRequest {
    teamId: string;
    name: string;
    state: "waiting" | "declined";
}

export interface TeamDoor {
    /** The first workspace of a new person, made without a form. The server decides who gets one. */
    start(name: string): Promise<Started>;
    /** Null when the ID names no team. */
    find(id: string): Promise<FoundTeam | null>;
    /** Null when it is not valid any more. */
    invitation(token: string): Promise<Invitation | null>;
    /** The id of the team, or null when the invitation was not taken. */
    accept(invitation: Invitation): Promise<string | null>;
    /** `member`: the person is in it already. */
    ask(team: Pick<FoundTeam, "id" | "name">): Promise<"asked" | "member">;
    /** Null when this server cannot say. */
    requests(): Promise<JoinRequest[] | null>;
    /** The id of the new team, or null when its name cannot be used. */
    create(name: string, sample: boolean): Promise<string | null>;
}

const REASONS: readonly string[] = ["invite", "join_request", "had_team", "guest", "demo"];
const TEAM_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The web's rule (`firstWorkspace.ts` in genos-frontend). */
const NAME_PART_MAX = 30;
const SLUG_MAX = 40;

/**
 * What goes into the name of a person's first workspace, or "" when that would not do: an address
 * must not become a team's name. Cut by characters, so that no sign is split in two.
 */
export function namePart(name: string): string {
    const part = [...name.replace(/\s+/g, " ").trim()].slice(0, NAME_PART_MAX).join("").trim();
    return part.includes("@") ? "" : part;
}

/** The link of an invitation, as genos-api writes it into the email. */
export const invitationAddress = (token: string): string =>
    `https://${GENOS_WEB_HOST}/accept-invite?token=${token}`;

/** What a person puts in to join: a team's ID, or the link of an invitation as the email has it. */
export function readEntry(
    text: string
): { kind: "team"; id: string } | { kind: "invitation"; token: string } | null {
    const entry = text.trim();
    if (TEAM_ID.test(entry)) return { kind: "team", id: entry.toLowerCase() };
    const token = /^https?:\/\/[^/\s]+\/accept-invite\/?\?(?:[^#\s]*&)?token=([^&#\s]+)/i.exec(
        entry
    )?.[1];
    if (!token) return null;
    try {
        return { kind: "invitation", token: decodeURIComponent(token) };
    } catch {
        return null;
    }
}

/** The address genos-api wants for a team. Nobody types or reads it (`teamEmail.ts` on the web). */
export function teamEmail(name: string, suffix: string): string {
    const slug = name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+/, "")
        .slice(0, SLUG_MAX)
        .replace(/-+$/, "");
    return `${slug || "team"}-${suffix}@teams.genosai.dev`;
}

/** The words genos-sockets files a request with: who asks, and for what. */
export const joinRequestBody = (
    { userId, name: userName }: { userId: string; name: string },
    teamId: string,
    [before, name, after]: [string, string, string]
) => {
    const text = (words: string, styles = {}) => ({ type: "text", text: words, styles });
    const props = { textColor: "default", textAlignment: "left", backgroundColor: "default" };
    const paragraph = (...content: unknown[]) => ({
        type: "paragraph",
        props,
        content,
        children: [],
    });
    const person = { teamId, userId, teamName: "N/A", userName, userEmail: "" };
    const more = { avatarImgPath: "", tsLastSeen: "", tsJoined: "", customStatus: "" };
    return [
        paragraph(
            { type: "mention", props: { ...person, ...more } },
            text(before),
            text(name, { bold: true, textColor: "pink" }),
            text(after)
        ),
        paragraph(text("Waiting for your approval...")),
        paragraph(),
    ];
};

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
type Row = Record<string, unknown>;

/** A route this server does not have yet: something else than genos-api's own no. */
const isMissing = (error: unknown): boolean =>
    error instanceof ApiError && !error.fromApi && (error.status === 404 || error.status === 405);
const isKind = (error: unknown, status: number): error is ApiError =>
    error instanceof ApiError && error.status === status;

function idOf(answer: { teamDetails?: Row } | null): string {
    const id = textOf(answer?.teamDetails?.teamId);
    if (!id) throw new ApiError("server");
    return id;
}

export function createTeamDoor(
    api: Api,
    { userId, name: userName }: { userId: string; name: string },
    /** A few letters and digits, new each time. */
    suffix: () => string,
    /** What the app shows now: Genos writes a new team's example content in it. */
    language?: () => string
): TeamDoor {
    const said = () => (language ? { language: language() } : {});
    return {
        async start(name) {
            try {
                const answer = await api.post<{ teamDetails?: Row }>("/api/v2/team/start/", {
                    team_name: name,
                    with_starter: true,
                    ...said(),
                });
                return { kind: "created", teamId: idOf(answer) };
            } catch (error) {
                if (isMissing(error)) return { kind: "refused", reason: "unknown" };
                if (!isKind(error, 409)) throw error;
                const reason = REASONS.includes(error.code ?? "") ? error.code : "unknown";
                return { kind: "refused", reason: reason as NoWorkspace };
            }
        },

        async find(id) {
            const answer = await api.get<{ exist?: boolean; teamDetails?: Row }>(
                "/api/v2/team/exist/",
                { team_id: id }
            );
            if (!answer?.exist || !answer.teamDetails) return null;
            const { teamId, teamName, teamEmail: email, teamImgPath } = answer.teamDetails;
            return {
                id: textOf(teamId) || id,
                name: textOf(teamName),
                email: textOf(email),
                picture: textOf(teamImgPath),
            };
        },

        async invitation(token) {
            const answer = await api.get<Row>("/api/v2/team/invite/preview/", { token });
            if (answer?.valid !== true) return null;
            return {
                token,
                name: textOf(answer.team_name),
                email: textOf(answer.invited_email),
            };
        },

        async accept({ token }) {
            try {
                const answer = await api.post<Row>("/api/v2/team/invite/accept/", { token });
                const id = textOf(answer?.team_id);
                if (!id) throw new ApiError("server");
                return id;
            } catch (error) {
                if (isKind(error, 400)) return null;
                throw error;
            }
        },

        async ask(team) {
            try {
                await api.post("/api/v2/team/join/requests/", { team_id: team.id });
                return "asked";
            } catch (error) {
                if (isKind(error, 409) && error.code === "member") return "member";
                if (!isMissing(error)) throw error;
            }
            await api.post("/api/v2/inbox/joinTeamRequest/", {
                team_id: team.id,
                item_body: joinRequestBody({ userId, name: userName }, team.id, [
                    " wants to join ",
                    team.name,
                    " team.",
                ]),
                item_optionals: { team_name: team.name },
            });
            return "asked";
        },

        async requests() {
            try {
                const answer = await api.get<{ requests?: Row[] }>("/api/v2/team/join/requests/");
                if (!Array.isArray(answer?.requests)) return null;
                return answer.requests.flatMap((row): JoinRequest[] => {
                    const { status } = row;
                    if (status !== "waiting" && status !== "declined") return [];
                    const [teamId, name] = [textOf(row.teamId), textOf(row.teamName)];
                    return teamId ? [{ teamId, name, state: status }] : [];
                });
            } catch (error) {
                if (isMissing(error)) return null;
                throw error;
            }
        },

        async create(name, sample) {
            try {
                const answer = await api.post<{ teamDetails?: Row }>("/api/v2/team/create/", {
                    team_name: name,
                    team_email: teamEmail(name, suffix()),
                    owner_id: userId,
                    // The server takes only the literal true, and it is left out when off.
                    ...(sample ? { with_starter: true } : {}),
                    ...said(),
                });
                return idOf(answer);
            } catch (error) {
                // Of what the app sends, only the name can be refused: most often it is taken.
                if (isKind(error, 400)) return null;
                throw error;
            }
        },
    };
}
