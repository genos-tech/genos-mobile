/**
 * Naming things while writing: "@" offers people and mention groups, "#" tasks, notes, projects
 * and group chats. What goes into the message is what the web puts there for the same choice.
 */
import { savedName } from "./ai-asks";
import { matchPeople, type Person } from "./mentions";
import type { NoteRow } from "./notes";
import type { Project } from "./projects";
import type { NodePart } from "./rich";
import { fits, wordsOf } from "./search";
import type { TaskRow } from "./task-server";

export const GROUPS_PATH = "/api/v2/mention-group/";

export interface Group {
    id: string;
    name: string;
    members: number;
}

export interface Reference {
    kind: "task" | "milestone" | "note" | "chat" | "project";
    title: string;
    /** A task's number, or what kind of thing it is told by the screen. */
    detail: string;
    part: NodePart;
}

export type Choice =
    /** `outside`: not in this chat, so it cannot read what names them. */
    | { kind: "person"; person: Person; outside: boolean }
    | { kind: "group"; group: Group }
    | Reference;

export function readGroups(answer: unknown): Group[] {
    const rows = (answer as { mentionGroups?: unknown } | null)?.mentionGroups;
    if (!Array.isArray(rows)) return [];
    return (rows as Record<string, unknown>[]).flatMap((row) =>
        typeof row?.groupId === "number" && typeof row.groupName === "string" && row.groupName
            ? [{ id: String(row.groupId), name: row.groupName, members: Number(row.memberCount) }]
            : []
    );
}

export const personPart = (person: Person): NodePart => ({
    type: "mention",
    props: { userId: person.userId, userName: savedName(person) },
});

export const groupPart = ({ id, name, members }: Group): NodePart => ({
    type: "mentionGroup",
    props: { groupName: name, groupId: id, memberCount: String(members) },
});

/** A list over the field is read at a glance, not scrolled through. */
export const MOST_CHOICES = 20;

/**
 * The people of the chat first, then the groups, then the rest of the team. The rest is offered
 * only once something is typed: "@" alone shows who is here.
 */
export function atChoices(
    query: string,
    here: Person[],
    team: Person[],
    groups: Group[]
): Choice[] {
    const person = (outside: boolean) => (one: Person) =>
        ({ kind: "person", person: one, outside }) as const;
    const inside = new Set(here.map(({ userId }) => userId));
    const words = wordsOf(query);
    return [
        ...matchPeople(here, query).map(person(false)),
        ...groups
            .filter((group) => fits(group.name, words))
            .map((group) => ({ kind: "group", group }) as const),
        ...(query
            ? matchPeople(
                  // Nobody is told apart while it is not known who is here.
                  inside.size ? team.filter(({ userId }) => !inside.has(userId)) : [],
                  query
              ).map(person(true))
            : []),
    ].slice(0, MOST_CHOICES);
}

export interface Sources {
    /** Found by the server for what is typed. */
    tasks: TaskRow[];
    notes: NoteRow[];
    chats: { id: string; name: string }[];
    projects: Project[];
}

const WEB_NOTE = {
    mine: "my",
    team: "team",
    task: "task",
    shared: "shared",
    chat: "chat",
} as const;

export function taskReference(row: TaskRow, query: string): Reference | null {
    if (row.projectId === null) return null;
    // Picked by its number, it stays short, as on the web.
    const squeezed = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const byNumber = !!query && squeezed(query) === squeezed(row.displayId);
    return {
        kind: row.isMilestone ? "milestone" : "task",
        title: row.title || row.displayId,
        detail: row.displayId,
        part: {
            type: "hashTask",
            props: {
                projectId: String(row.projectId),
                taskId: row.id,
                displayId: row.displayId,
                title: row.title,
                labelMode: byNumber ? "id" : "",
            },
        },
    };
}

export const noteReference = (note: NoteRow): Reference => ({
    kind: "note",
    title: note.title,
    detail: note.place,
    part: {
        type: "hashNote",
        props: {
            noteKind: WEB_NOTE[note.section],
            noteId: note.id,
            title: note.title,
            projectId: "",
            taskId: "",
            chatType: "",
            chatId: "",
            threadId: "0",
            ...note.link,
        },
    },
});

export const chatReference = ({ id, name }: { id: string; name: string }): Reference => ({
    kind: "chat",
    title: name,
    detail: "",
    part: { type: "hashChat", props: { chatId: id, chatName: name } },
});

export const projectReference = ({ id, name }: Project): Reference => ({
    kind: "project",
    title: name,
    detail: "",
    part: { type: "hashProject", props: { projectId: String(id), projectName: name } },
});

/** Of each kind this many while other kinds have something too. */
const OF_A_KIND = 6;

/** Tasks first, then notes, group chats and projects. */
export function hashChoices(
    query: string,
    { tasks, notes, chats, projects }: Sources
): Reference[] {
    const words = wordsOf(query);
    const kinds = [
        tasks.flatMap((row) => taskReference(row, query) ?? []),
        notes
            .filter((note) => note.title && fits(note.title, words))
            .sort((a, b) => b.at - a.at)
            .map(noteReference),
        chats.filter((chat) => fits(chat.name, words)).map(chatReference),
        projects.filter((project) => fits(project.name, words)).map(projectReference),
    ];
    return kinds.flatMap((some) => some.slice(0, OF_A_KIND)).slice(0, MOST_CHOICES);
}

/** The people a sent message named who cannot read the chat (`nonMemberMentions`). */
export interface NonMembers {
    scope: "channel" | "project";
    scopeId: string;
    scopeName: string;
    users: Person[];
    /** Whether the writer may add them. */
    canAdd: boolean;
}

export function readNonMembers(value: unknown): NonMembers | null {
    const report = value as Record<string, unknown> | null | undefined;
    const { scopeKind: scope, scopeId, scopeName, users, canAdd } = report ?? {};
    if (scope !== "channel" && scope !== "project") return null;
    if (typeof scopeId !== "string" || !Array.isArray(users)) return null;
    const people = (users as Record<string, unknown>[]).flatMap((user) =>
        typeof user?.userId === "string"
            ? [{ userId: user.userId, name: String(user.userName ?? "") }]
            : []
    );
    if (!people.length) return null;
    return {
        scope,
        scopeId,
        scopeName: String(scopeName ?? ""),
        users: people,
        canAdd: canAdd !== false,
    };
}

/** The card an added person finds in their inbox: the same as the web's. */
export function addedNotice(
    teamId: string,
    actor: Person,
    { scope, scopeId, scopeName }: NonMembers,
    receiverId: string
) {
    const plain = { textColor: "default", textAlignment: "left", backgroundColor: "default" };
    return {
        team_id: teamId,
        sender_id: actor.userId,
        receiver_id: receiverId,
        item_type: 0,
        item_body: [
            {
                type: "paragraph",
                props: plain,
                content: [
                    {
                        type: "mention",
                        props: { teamId, userId: actor.userId, userName: actor.name },
                    },
                    {
                        type: "text",
                        text: ` added you to the ${scope === "project" ? "project" : "group"}: `,
                        styles: {},
                    },
                    { type: "text", text: scopeName, styles: { bold: true, textColor: "pink" } },
                ],
                children: [],
            },
        ],
        item_optionals:
            scope === "project"
                ? { project_id: Number(scopeId), project_name: scopeName }
                : { gm_id: scopeId, gm_name: scopeName },
    };
}
