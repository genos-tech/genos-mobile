/**
 * Every action that waits for the server shows that it is working (`features/working/working.ts`).
 * This is the list of all of them, by how each shows it, and the check that none is added without
 * a place in it: it reads the app's source for calls on the things that talk to the server.
 *
 * A new call fails this test. Give it its line: under the way it shows itself, and if it has none,
 * wrap it in `working(...)` and list it under `OVER_THE_SCREEN`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** `working(...)`: the sign over the whole screen, for a menu or a question that is gone by then. */
const OVER_THE_SCREEN = `
features/chat/not-notified data.addMembers
features/chat/use-message-actions data.actions.remove
features/huddle/use-things openCall.putOn openCall.takeOff
features/notes/import-file data.noteActions.importFile
features/notes/use-folder-actions does.create does.rename does.remove
features/notes/use-note-actions data.notes.anew data.noteActions.remove data.noteActions.markdown
features/safety/actions safety.block safety.unblock
features/tasks/use-attach server.removeLink server.removeFile
features/tasks/use-custom-fields server.setValue tasks.relate
features/tasks/use-edits server.setMilestoneAssignee tasks.relate
features/tasks/use-outsiders data.projectAdmin.add
features/tasks/use-relations server.move server.block server.unblock tasks.relate tasks.refresh
features/tasks/use-task-actions tasks.remove tasks.ask server.addNote
features/teams/open-in-team working.otherTeamOf
`;

/** The button or the row that was tapped shows it, and takes no second tap. */
const IN_PLACE = `
features/ask/actions ask.saveAsNote
features/ask/change ask.decide
features/ask/consent ask.allow
features/chat-page/use-leaving data.chatMembers.leave
features/chat-page/use-managing admin.setRole admin.giveTo admin.archive admin.takeOut
features/chat/use-message-actions data.actions.edit
features/chat/use-thread-links links.addNote
features/chats/new-chat-screen starter.direct starter.group data.chats.started
features/chats/use-groups finder.ask finder.join data.chats.started
features/huddle/people-sheet openCall.ring
features/huddle/start-screen huddle.enter
features/huddle/things openCall.takeOff
features/notes/move-folder-screen does.move
features/notes/move-note-screen does.move
features/notes/use-folder-actions does.newNote
features/people/member-admin admin.setRole admin.remove admin.openWork
features/people/person-screen starter.direct
features/projects/add-people-screen admin.add
features/projects/use-managing admin.setRole admin.giveTo admin.archive admin.openWork admin.takeOut admin.leave
features/safety/block-screen safety.block
features/safety/blocked-partner safety.unblock
features/safety/blocked-screen safety.unblock
features/safety/person-safety safety.unblock
features/safety/report-screen safety.report
features/session/sign-in server.secondStep server.passkeyRequest server.passkey server.browserStartUrl
features/session/welcome-screen door.start
features/teams/own-team door.start door.create
features/tasks/comment-field tasks.comment
features/tasks/new-milestone-screen tasks.addMilestone
features/tasks/repeat-screen tasks.ask server.pauseRepeat server.setRepeat server.stopRepeat
features/tasks/task-remind-screen tasks.ask server.remind server.cancelReminder
features/tasks/use-attach tasks.relate server.addLink
features/tasks/use-edits tasks.addSubTask tasks.people tasks.tags
features/teams/team-entry door.find door.invitation door.accept door.ask door.create
features/chat-page/delete-group-screen admin.remove
features/chat-page/edit-group-screen admin.edit admin.savePicture
features/people/edit-team-screen admin.rename admin.savePicture
features/people/invite-screen admin.invite
features/projects/edit-project-screen admin.edit admin.savePicture
features/tasks/repeat-screen tasks.relate
features/todos/repeat-screen todos.saveRepeat todos.removeRepeat
features/todos/tag-screen todos.saveTag todos.removeTag todos.edit
features/people/edit-profile-screen profile.save profile.savePicture
features/people/presence-row profile.save
features/people/status-screen profile.save
features/session/account-screen session.signOut
features/session/welcome-screen session.signOut
`;

/** The screen shows what was done at once, and puts it back if the server says no. */
const AT_ONCE = `
app/(tabs)/(chats,inbox,tasks,notes)/_layout inbox.mark
features/ask/actions ask.rate ask.undo
features/ask/ask-field ask.send ask.stop
features/ask/ask-screen ask.pin
features/chat-page/use-pins pins.pin
features/chat/use-message-actions data.actions.react data.flags.flag data.flags.unflag data.flags.complete data.sync.retry
features/chat/write-message data.sync.write data.outgoing.take
features/chat/use-thread-links links.mute
features/inbox/inbox-screen inbox.mark inbox.markAll inbox.takeBack
features/inbox/use-inbox inbox.answer inbox.takeAnswerBack inbox.decide
features/notes/use-note-favorites does.star
features/chat/chat-ask-line data.chatAsks.act
features/tasks/use-comment-actions tasks.react tasks.deleteComment tasks.askAct data.flags.flag data.flags.unflag data.flags.complete
features/tasks/use-edits tasks.change
features/tasks/use-task-actions server.mute tasks.change
features/tasks/use-task-swipe tasks.change
features/todos/todo-remind-screen todos.remind
features/todos/todo-screen todos.add todos.edit todos.tick todos.retry
features/todos/use-todo-acts todos.edit todos.remove
features/todos/use-todos todos.tick todos.clearPutBack
features/flags/flagged-screen actions.complete actions.reopen
features/inbox/request-card actions.answer actions.decide actions.takeBack
features/tasks/task-screen actions.toggle actions.reactMore
`;

/** Loads what a screen or a list shows: it has its own waiting look. */
const READS = `
features/ask/earlier-screen ask.sessions ask.open
features/ask/ask-screen ask.open
features/ask/suggestions data.team ask.skills
features/calendar/today-calendar data.calendar.refresh
features/capture/capture-chips capture.people
features/tasks/use-tasks tasks.usesEffort
features/chat/choices data.team data.groups data.notes.refresh data.tasks.refresh data.tasks.search
features/chat/composer data.gifs
features/chat/use-room data.people
features/chat/use-thread-links links.muted links.tasks links.note
features/chats/colleagues starter.people
features/chats/new-chat-screen data.chats.refresh
features/chats/use-groups finder.groups
features/find/use-find finder.ask finder.again data.notes.fresh data.store.taskPages
features/huddle/people-sheet openCall.ringable
features/huddle/settings-screen openNotices.refresh
features/inbox/inbox-screen inbox.refresh inbox.retry
features/agent-work/agent-work-screen inbox.refresh inbox.tidy
features/links/linked-message data.linked
features/notes/use-note-actions data.noteActions.facts data.noteCopies.refresh
features/safety/blocked-screen safety.refresh
features/safety/report-request inbox.refresh
features/tasks/task-head inbox.refresh
features/tasks/history-screen tasks.ask server.history
features/tasks/project-screen tasks.refresh
features/tasks/repeat-screen server.repeat
features/tasks/task-list tasks.retry
features/tasks/task-remind-screen server.reminder
features/tasks/task-screen tasks.refresh
features/tasks/tasks-screen tasks.refresh
features/tasks/use-attach tasks.refresh
features/tasks/use-custom-fields tasks.beside server.customFields tasks.people
features/tasks/use-description tasks.refresh
features/tasks/use-outsiders data.starter.people data.projectProfiles.load
features/tasks/use-task-actions tasks.beside server.muted server.reminder server.note tasks.forgetBeside
features/teams/join-team-screen data.teams.refresh
features/teams/team-of-link data.teams.refresh
features/teams/use-team-door door.requests
features/todos/not-loaded todos.again
features/todos/use-todo-part todos.again todos.refresh
features/chat-page/use-pins pins.retry
features/tasks/task-remind-screen tasks.forgetBeside
features/tasks/use-tasks tasks.search
features/emoji/use-emoji data.pictures.find
features/find/find-rows tasks.find
features/todos/todo-remind-screen todos.find
features/todos/todo-screen todos.find
features/flags/flagged-screen actions.refresh actions.retry
`;

/** Stays on this device, runs behind the screen, or is the call's own controls. */
const NOT_WAITED_FOR = `
features/ask/actions data.capture.take
features/ask/ask-field ask.pick ask.write ask.startNew
features/ask/ask-screen ask.startNew ask.write
features/ask/open-ask ask.about ask.askAbout
features/capture/capture-screen data.outgoing.uri capture.begin capture.refreshProjects capture.end capture.change capture.save capture.undo capture.retry capture.edit capture.discard
features/chat/chat-screen data.chats.onEvent
features/chat/composer data.refusals.clear data.chats.saveDraft
features/chat/not-notified data.whenNotNotified
features/chat/use-copy-link data.store.byIds
features/chat/use-message-actions data.refusals.clear data.store.removeUnsent data.capture.take
features/chat/use-room data.reads.seen data.chats.read
features/chat/write-message data.appDrafts.take data.appDrafts.taken data.appDrafts.giveBack
features/emoji/picker-screen data.pictures.ready
features/find/use-find finder.close data.find.finder
features/huddle/call-screen openCall.toggle openCall.turnCamera openCall.leave openCall.rejoin openCall.stay
features/huddle/react-tray openCall.react openCall.raiseHand
features/huddle/start-screen huddle.leave
features/huddle/settings-screen openNotices.set
features/inbox/inbox-screen inbox.tidy
features/inbox/use-inbox inbox.saveDraft
features/navigation/genos-line capture.undo
features/push/push-host tasks.commentOnce
features/share/share capture.take data.chats.saveDraft
features/tasks/comment-field tasks.people
features/tasks/use-comment-actions data.capture.take tasks.editComment
features/todos/use-todo-acts capture.take
components/swipe actions.find
features/chat/message-row actions.find
features/inbox/request-card actions.open actions.type
features/session/check-account session.signOut
features/session/welcome-screen session.confirm
features/tasks/task-screen actions.who
features/teams/change-team session.changeTeam
`;

/** What talks to the server, as the screens call it. */
const CALLS =
    /(?:\b(admin|server|tasks|todos|does|safety|inbox|finder|starter|capture|pins|links|ask|door|huddle|profile|session|actions)[!?]?\.|\bdata[!?]?\.(\w+)[!?]?\.|\bdata[!?]?\.(?=\w+\()|\b(openCall|openNotices)\(\)[!?]?\.)(\w+)(?:<[^>()]*>)?\(/g;
/** Only looks at what the device has. */
const LOOKS = new Set([
    "get",
    "subscribe",
    "isOffline",
    "watch",
    "follow",
    "has",
    "hasEnded",
    "map",
    "filter",
    "slice",
    "failed",
    "state",
    "look",
    "invitationAddress",
    "itemsOf",
]);

/** How the session keeps itself, which nobody taps. */
const isPlumbing = ([, receiver, , , call]: RegExpMatchArray) =>
    receiver === "session" &&
    ["addWiper", "accessToken", "start", "restore", "discard", "finishSignOut"].includes(call!);

const SRC = join(__dirname, "..", "src");
const sources = (folder: string): string[] =>
    readdirSync(join(SRC, folder), { withFileTypes: true }).flatMap((entry) => {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        // The data itself is not a screen.
        if (path === "features/data") return [];
        if (entry.isDirectory()) return sources(path);
        return /\.tsx?$/.test(path) ? [path] : [];
    });
const read = (file: string) =>
    readFileSync(join(SRC, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
        // A chain that the formatter broke over lines is one call.
        .replace(/\s*\n\s*([!?]?\.)/g, "$1");

const found = new Set(
    sources("").flatMap((file) =>
        [...read(file).matchAll(CALLS)]
            .filter((call) => !LOOKS.has(call[4]!) && !isPlumbing(call))
            .map((call) => {
                const receiver = call[1] ?? (call[2] ? `data.${call[2]}` : (call[3] ?? "data"));
                return `${file.replace(/\.tsx?$/, "")} ${receiver}.${call[4]}`;
            })
    )
);

const listed = (list: string) =>
    list
        .trim()
        .split("\n")
        .flatMap((line) => {
            const [file, ...calls] = line.split(" ");
            return calls.map((call) => `${file} ${call}`);
        });
/** `working.x` names what is not one of the calls above, and is checked only for the wrap. */
const all = [OVER_THE_SCREEN, IN_PLACE, AT_ONCE, READS, NOT_WAITED_FOR].flatMap(listed);
const checked = all.filter((one) => !one.includes(" working."));

test("every action that talks to the server is in the list", () => {
    expect([...found].filter((one) => !checked.includes(one)).sort()).toEqual([]);
});

test("the list names nothing that is gone", () => {
    expect(checked.filter((one) => !found.has(one)).sort()).toEqual([]);
});

test("what is said to show over the screen is wrapped in `working`", () => {
    const files = [...new Set(listed(OVER_THE_SCREEN).map((one) => one.split(" ")[0]!))];
    const without = files.filter((file) => {
        const name = sources("").find((one) => one.replace(/\.tsx?$/, "") === file);
        return !name || !/\bworking\(/.test(read(name));
    });
    expect(without).toEqual([]);
});
