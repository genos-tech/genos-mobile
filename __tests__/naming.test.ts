import { addedNotice, atChoices, hashChoices, readGroups, readNonMembers } from "@shared/naming";
import type { NoteRow } from "@shared/notes";
import type { TaskRow } from "@shared/task-server";

const person = (userId: string, name: string) => ({ userId, name });
const task = (over: Partial<TaskRow> = {}) =>
    ({
        id: "215",
        projectId: 4,
        displayId: "KSK-214",
        title: "Ticket button",
        isMilestone: false,
        ...over,
    }) as TaskRow;
const note = (over: Partial<NoteRow>) =>
    ({ id: "9", section: "mine", title: "Visit notes", place: "", at: 1, ...over }) as NoteRow;
const nothing = { tasks: [], notes: [], chats: [], projects: [] };
const titles = (choices: ReturnType<typeof atChoices>) =>
    choices.map((one) =>
        one.kind === "person"
            ? `${one.person.name}${one.outside ? " (outside)" : ""}`
            : one.kind === "group"
              ? one.group.name
              : one.title
    );

test("groups are read as far as they make sense", () => {
    expect(
        readGroups({
            mentionGroups: [
                { groupId: 1, groupName: "design", memberCount: 2 },
                { groupId: 2 },
                null,
            ],
        })
    ).toEqual([{ id: "1", name: "design", members: 2 }]);
    expect(readGroups("no")).toEqual([]);
});

test("after @: the chat's people, the groups, and others only once something is typed", () => {
    const here = [person("a", "Dana Ito")];
    const team = [person("a", "Dana Ito"), person("b", "Dan Reyes")];
    const groups = [{ id: "1", name: "design", members: 2 }];
    expect(titles(atChoices("", here, team, groups))).toEqual(["Dana Ito", "design"]);
    expect(titles(atChoices("d", here, team, groups))).toEqual([
        "Dana Ito",
        "design",
        "Dan Reyes (outside)",
    ]);
    // While the people of the chat are not known, nobody is called an outsider.
    expect(titles(atChoices("d", [], team, groups))).toEqual(["design"]);
});

test("after #: tasks, notes, group chats and projects, as the web would send them", () => {
    const choices = hashChoices("ki", {
        tasks: [task({ title: "Kiosk text" }), task({ id: "7", projectId: null })],
        notes: [
            note({
                title: "Kiosk hours",
                section: "chat",
                link: { chatType: "gm", chatId: "c2" },
            }),
            note({ id: "10", title: "Other" }),
        ],
        chats: [{ id: "c3", name: "Kiosk launch" }],
        projects: [{ id: 4, name: "Kiosk" }],
    });
    expect(choices.map(({ kind }) => kind)).toEqual(["task", "note", "chat", "project"]);
    expect(choices.map(({ part }) => part)).toMatchObject([
        { type: "hashTask", props: { projectId: "4", taskId: "215", labelMode: "" } },
        {
            type: "hashNote",
            props: { noteKind: "chat", noteId: "9", chatType: "gm", chatId: "c2", threadId: "0" },
        },
        { type: "hashChat", props: { chatId: "c3", chatName: "Kiosk launch" } },
        { type: "hashProject", props: { projectId: "4", projectName: "Kiosk" } },
    ]);
});

test("a task found by its number is named by its number alone", () => {
    const [found] = hashChoices("ksk214", { ...nothing, tasks: [task()] });
    expect(found?.part.props.labelMode).toBe("id");
});

test("the report of people left untold", () => {
    const report = {
        scopeKind: "project",
        scopeId: "4",
        scopeName: "Kiosk",
        users: [{ userId: "b", userName: "Ben" }],
    };
    expect(readNonMembers(report)).toEqual({
        scope: "project",
        scopeId: "4",
        scopeName: "Kiosk",
        users: [person("b", "Ben")],
        canAdd: true,
    });
    expect(readNonMembers({ ...report, canAdd: false })?.canAdd).toBe(false);
    // Kinds that are not chats, and odd answers, ask nothing.
    for (const odd of [null, {}, { ...report, users: [] }, { ...report, scopeKind: "x" }]) {
        expect(readNonMembers(odd)).toBeNull();
    }
});

test("the card for someone who was added", () => {
    const found = readNonMembers({
        scopeKind: "channel",
        scopeId: "c1",
        scopeName: "Launch",
        users: [{ userId: "b", userName: "Ben" }],
    })!;
    expect(addedNotice("t", person("me", "Mika"), found, "b")).toMatchObject({
        team_id: "t",
        sender_id: "me",
        receiver_id: "b",
        item_type: 0,
        item_optionals: { gm_id: "c1", gm_name: "Launch" },
        item_body: [
            {
                content: [
                    { type: "mention", props: { userId: "me", userName: "Mika" } },
                    { text: " added you to the group: " },
                    { text: "Launch" },
                ],
            },
        ],
    });
});
