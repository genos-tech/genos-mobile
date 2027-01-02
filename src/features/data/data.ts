/**
 * The signed-in person's data while the app runs: the store on the device and, when the build has
 * servers, the API and the live connection. It is all of one team: another one has its own store
 * and its own connection. Sign-out stops all of it and deletes the databases of every team.
 */
import * as Crypto from "expo-crypto";
import { getCalendars, getLocales } from "expo-localization";
import { useSyncExternalStore } from "react";
import { AppState, Settings } from "react-native";

import { findParts, type FindParts } from "@/features/find/find-parts";
import { choices } from "@/features/choices/choices";
import { api as anyones, session } from "@/features/session/session";
import { testTeams } from "@/features/session/test-session";
import {
    createStore,
    limitBeside,
    migrate,
    type NotSent,
    notSent,
} from "@/features/offline/store";
import { appLocale } from "@/i18n";
import { dateOf } from "@/i18n/time";
import { databases, openDatabase, removeDatabases } from "@/platform/database";
import { emojiFolder } from "@/platform/emoji-folder";
import { openStream } from "@/platform/http";
import { log } from "@/platform/log";
import { noticeMs } from "@/platform/screen-reader";
import { servers } from "@/platform/servers";
import { markCheck } from "@/platform/simulator-check";
import { connectSocket } from "@/platform/socket";
import { placeOf } from "@/platform/team-place";
import { download } from "@/platform/transfer";
import {
    afterCall,
    heardOfNotices,
    onHuddleEvent,
    refreshHuddles,
    startHuddles,
    stopHuddles,
} from "@/features/huddle/huddle";
import { filtered } from "@/features/safety/filtered";
import { attachToTask } from "@/features/tasks/attach";
import { tellFilesMissed } from "@/features/capture/files-missed";
import { createAhead } from "@shared/ahead";
import { type AgentBoard, createAgentBoard } from "@shared/agent-board";
import { ApiError, apiUntil, createStreams } from "@shared/api";
import { type AppDrafts, createAppDrafts } from "@shared/app-drafts";
import { askOnce } from "@shared/ask-once";
import { type Calendar, createCalendar, loadCalendar } from "@shared/calendar";
import { type Ask, type AskOptions, createAsk } from "@shared/ask";
import { type Capture, createCapture } from "@shared/capture";
import { createCaptureServer } from "@shared/capture-server";
import { type ChatAdmin, createChatAdmin } from "@shared/chat-admin";
import { type ChatMembers, createChatMembers } from "@shared/chat-members";
import { type ChatPins, createChatPins } from "@shared/chat-pins";
import { type ChatProfiles, createChatProfiles } from "@shared/chat-profile";
import { type Chats, createChats } from "@shared/chats";
import { createFlags, type Flags } from "@shared/flags";
import { createInbox, type Inbox } from "@shared/inbox";
import {
    addedNotice,
    type Group,
    GROUPS_PATH,
    type NonMembers,
    readGroups,
    readNonMembers,
} from "@shared/naming";
import { createInboxServer } from "@shared/inbox-server";
import { LiveConnection } from "@shared/live";
import { createTitleHint, type TitleHint } from "@shared/title-hint";
import type { OpenAccount } from "@shared/session";
import { type Actions, createActions } from "@shared/actions";
import type { Person } from "@shared/mentions";
import { createMyTeams, type MyTeams } from "@shared/my-teams";
import { createPagePictures, type PagePictures } from "@shared/page-pictures";
import { createNoteCopies, loadNoteCopy, type NoteCopies } from "@shared/kept-notes";
import { createNoteActions, type NoteActions } from "@shared/note-actions";
import { createNoteFolders, type NoteFolders } from "@shared/note-folders";
import { createDecisions, type Decisions } from "@shared/decisions";
import { createNotes, loadNotes, type Notes } from "@shared/notes";
import { peopleOf } from "@shared/people";
import { createMentionGroups, type MentionGroups } from "@shared/mention-group";
import { createTeamAdmin, type TeamAdmin } from "@shared/team-admin";
import { createTeamProfiles, type TeamProfiles } from "@shared/team-profile";
import { createMyProfile, type MyProfile } from "@shared/my-profile";
import { createProfilePictures, type ProfilePictures } from "@shared/profile-pictures";
import { createPresence, type Presence } from "@shared/presence";
import { createProjectAdmin, type ProjectAdmin } from "@shared/project-admin";
import { createProjectProfiles, type ProjectProfiles } from "@shared/project-profile";
import type { RefWords } from "@shared/body";
import { createEmojiPictures, type EmojiPictures } from "@shared/emoji-pictures";
import { createEmoji, type Emoji } from "@shared/emoji-store";
import { createViewChoices, type ViewChoices } from "@shared/view-choices";
import { GIF_PAGE, GIF_PATH, type GifPage, readGifs } from "@shared/gif";
import { createSearch, type Search } from "@shared/search";
import { findLinked, type Linked } from "@shared/linked";
import { createGroupFinder, type GroupFinder } from "@shared/find-groups";
import { createStarter, type Starter } from "@shared/start-chat";
import type { Files } from "@shared/files";
import { type ChatAsksStore, createChatAsks } from "@shared/chat-asks";
import { createTaskServer } from "@shared/task-server";
import { createTasks, type Tasks } from "@shared/tasks";
import { createTodoServer } from "@shared/todo-server";
import { createTodos, type Todos } from "@shared/todos";
import { myTeams, type Team } from "@shared/teams";
import { createThread, type Thread } from "@shared/thread";
import { createThreadLinks, type ThreadLinks } from "@shared/thread-links";
import type { Outgoing } from "@shared/outgoing";
import { createReads, type Reads } from "@shared/reads";
import { createRefusals, type Refusals } from "@shared/refusal";
import { createSafety, type Safety, type SafetyState, watchBlocks } from "@shared/safety";
import { createTidy, type Tidy } from "@shared/tidy";
import { createRoom, type Room } from "@shared/room";
import { createSync } from "@shared/sync";
import { createZoneReport } from "@shared/time-zone";

import { deleteMessageFiles, openMessageFiles, openOutgoing } from "./message-files";
import { createOtherTeams } from "./other-teams";

/** The key of what was typed for Genos, next to what was typed in chats. */
const ASK_DRAFT = "ask";

export interface Data {
    store: ReturnType<typeof createStore>;
    /** The teams the person can change to, this one included. */
    teams: MyTeams;
    chats: Chats;
    /** Who is online. */
    presence: Presence;
    /** Whose picture is where. */
    profilePictures: ProfilePictures;
    /** Who a group such as "@design" stands for. */
    mentionGroups: MentionGroups;
    teamProfiles: TeamProfiles;
    teamAdmin: TeamAdmin;
    myProfile: MyProfile;
    /** What a project is, as it was last read. */
    projectProfiles: ProjectProfiles;
    projectAdmin: ProjectAdmin;
    /** What a chat is and who is in it, as it was last read. */
    chatProfiles: ChatProfiles;
    /** The messages pinned in a chat for everyone. */
    chatPins: ChatPins;
    chatMembers: ChatMembers;
    chatAdmin: ChatAdmin;
    /** For starting a chat. Absent in a build with no servers. */
    starter: Starter | null;
    /** The groups of the team one is not in. Absent in a build with no servers. */
    groupFinder: GroupFinder | null;
    /** The team's emoji, the quick reactions and those used of late. */
    emoji: Emoji;
    /** What was chosen on the web app's pages, kept for their next opening. */
    viewChoices: ViewChoices;
    /** Who else is in the team, for naming. Asked once. */
    team: () => Promise<Person[]>;
    /** The team's mention groups. */
    groups: () => Promise<Group[]>;
    /** Adds people to the chat or project they were named in. Resolves those it did not add. */
    addMembers: (report: NonMembers) => Promise<string[]>;
    /** Heard when a sent message names people who cannot read it. */
    whenNotNotified: (listener: (report: NonMembers) => void) => () => void;
    /** The small pictures of the built-in emoji, kept on the device. */
    pictures: EmojiPictures;
    /** The server's GIF search; without words, what is popular now. */
    gifs: (query: string, offset?: string) => Promise<GifPage>;
    /** Quick capture: what is written there, and what waits to be saved. */
    capture: Capture;
    /** Whether a task that is being written is there already. */
    titleHint: TitleHint;
    /** Requests, mentions and reminders. */
    inbox: Inbox;
    /** What the person's AI apps do, as the server last told it. */
    agents: AgentBoard;
    /** Messages flagged for later, and reminders of them. */
    flags: Flags;
    tasks: Tasks;
    chatAsks: ChatAsksStore;
    todos: Todos;
    /** The events of the person's Google calendars, today and the days after. */
    calendar: Calendar;
    /** The lists of notes. A note itself opens in the editor of the web app. */
    notes: Notes;
    /** Report and block: whether the server offers it, and whom this person blocked. */
    safety: Safety;
    /** The answers on the lines of a tidy report. */
    tidy: Tidy;
    /** What the content filter did not take, by field. */
    refusals: Refusals;
    /** What connected AI apps wrote for this person to send. */
    appDrafts: AppDrafts;
    /** The task, the note and the mute of one thread. */
    threadLinks: ThreadLinks;
    /** What is read of a note while that editor loads. */
    noteCopies: NoteCopies;
    /** How the web app's pages looked as they opened, to show while they load. */
    pagePictures: PagePictures;
    /** New folders and notes, and what is done with a folder. */
    noteFolders: NoteFolders;
    noteActions: NoteActions;
    decisions: Decisions;
    /** Absent in a build with no servers. */
    sync: ReturnType<typeof createSync> | null;
    reads: Reads | null;
    /** The chat, not opened yet. `at`: at that message instead of at its end. */
    room: (channelId: string, at?: string) => Room;
    /** One thread of a chat, not opened yet. */
    thread: (channelId: string, rootId: string) => Thread;
    /** Search in every chat, or in one. */
    search: (refs: RefWords, channelId?: string) => Search;
    /** The ids of what a link of the website counts in its own way. */
    linked: (
        channelId: string,
        link: { threadId?: string; messageId?: string }
    ) => Promise<Linked | null>;
    /** Open on a screen, so they hear of a new connection. */
    rooms: Set<Room | Thread>;
    actions: Actions;
    /** The conversation with Genos. */
    ask: Ask;
    /** The pictures and files of messages. */
    files: Files;
    /** Those on their way to the server. */
    outgoing: Outgoing;
    /** Who can be named in a chat, or null without an answer. */
    people: (channelId: string) => Promise<Person[] | null>;
    userId: string;
    /** What was opened lately, the favorites, and the search over everything. */
    find: FindParts;
}

type Running = Data & { stop: () => Promise<void>; notSent: () => Promise<NotSent> };

/**
 * Ends every part, also when one of them cannot be ended: nothing may go on after a sign-out.
 * Rejects then, but only when all had their turn.
 */
async function stopAll(parts: (() => unknown)[]): Promise<void> {
    const ends = await Promise.allSettled(parts.map(async (part) => part()));
    const failed = ends.find((end) => end.status === "rejected");
    if (failed) throw failed.reason;
}

let running: Promise<Running | null> | null = null;
/** Resolves when what was paused last has ended. Never rejects. */
let paused: Promise<void> = Promise.resolve();

/** The lists of notes are not asked for ahead again sooner than this. */
const FRESH_NOTES_MS = 10 * 60_000;

/** What the screens see of it. */
export type DataState =
    | { status: "starting" }
    | { status: "ready"; data: Data }
    | { status: "failed" };

let shown: DataState = { status: "starting" };
let lastAccount: OpenAccount | null = null;
const listeners = new Set<() => void>();

function show(state: DataState) {
    shown = state;
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

/** The data of the team that is open. Null while it opens, or when it could not. */
export const openData = (): Data | null => (shown.status === "ready" ? shown.data : null);

export const useDataState = (): DataState => useSyncExternalStore(subscribe, () => shown);

const others = createOtherTeams({
    start: (account) => start(account, true),
    databases,
    onError: (error) => log.warn("team.failed", { name: (error as Error).name }),
});

/** The teams as the team that is left knew them, for the one that opens next. */
let knownTeams: Team[] | null = null;
/** And whom the person blocked: that holds in all of their teams. */
let knownSafety: SafetyState | null = null;

const reportZone = createZoneReport(() => getCalendars()[0]?.timeZone ?? null);

/** `unseen`: only to send what waits in this team, while another one is open. */
async function start(account: OpenAccount, unseen = false): Promise<Running> {
    const place = placeOf(account);
    if (!unseen) {
        await paused;
        await others.release(place, account);
    }
    const database = await openDatabase(place);
    await migrate(database);
    markCheck("genosStore", "encrypted");
    const stored = createStore(database);
    // First: the screens wait for these, so that they are drawn as they were left.
    if (!unseen) await choices.open(stored);
    const forgetChoices = unseen ? [] : [() => choices.close()];
    const liveBase = servers.live;
    const onError = (error: unknown) => log.warn("sync.failed", { name: (error as Error).name });
    const files = await openMessageFiles(onError);
    // Made further down, and asked only once the app is under way.
    let keptNotes: NoteCopies | undefined;
    const store: typeof stored = {
        ...stored,
        // With a chat that is gone here, its files go too. The others are fetched again. So do
        // the notes of chats: a copy does not say which chat it is of.
        async forget(channelId) {
            await stored.forget(channelId);
            files.clear();
            await keptNotes?.lost("chat").catch(onError);
        },
        async keepTaskPagesOf(projectIds) {
            await stored.keepTaskPagesOf(projectIds);
            await keptNotes?.ofProjects(projectIds).catch(onError);
        },
    };
    const outgoing = openOutgoing(store, files, place, unseen, onError);
    await outgoing.open();
    store.onChange(({ kind }) => {
        if (kind === "confirmed" || kind === "unsent") void outgoing.tidy();
    });
    const { userId, teamId } = account;
    let ended = false;
    const api = anyones && apiUntil(anyones, () => ended);
    const end = () => {
        ended = true;
    };
    const teams = createMyTeams({
        store,
        load: api && liveBase ? () => myTeams(api) : async () => (await testTeams()) ?? [],
        known: knownTeams,
        onList: (list) => {
            const ids = list.map((team) => team.id);
            void others
                .keepOnly(account, place, ids)
                // The pictures of a team that is gone go too. The others are fetched again.
                .then((any) => (any ? files.clear() : undefined))
                .catch(onError);
        },
        onError,
    });
    await teams.open();
    const rooms = new Set<Room | Thread>();
    const stopFiles = [() => files.stop(), () => outgoing.stop()];
    const unreadIn = (chats: Chats, channelId: string) => {
        const chat = chats.get().chats.find((one) => one.id === channelId);
        if (!chat) return null;
        return { count: chat.unreadCount, upTo: chat.latestMessage, readSeq: chat.lastReadSeq };
    };
    const kindIn = (chats: Chats, channelId: string) =>
        chats.get().chats.find((one) => one.id === channelId)?.kind;
    const me = { userId, userName: account.name };
    const unheard = new Set<(report: NonMembers) => void>();
    const whenNotNotified = (listener: (report: NonMembers) => void) => {
        unheard.add(listener);
        return () => void unheard.delete(listener);
    };
    /** The team is long and changes rarely; one that could not be had is asked for again. */
    let teamAsked: Promise<Person[]> | null = null;
    const teamOf = (starter: Starter | null) => () =>
        (teamAsked ??= (starter?.people() ?? Promise.resolve([])).then(
            (all) =>
                all.filter((one) => !one.external).map(({ userId, name }) => ({ userId, name })),
            (error: unknown) => {
                teamAsked = null;
                throw error;
            }
        ));
    const capture = createCapture({
        store,
        server: api && liveBase ? createCaptureServer(api, userId, teamId) : null,
        me: { userId, name: account.name },
        newId: () => Crypto.randomUUID(),
        today: () => dateOf(Date.now()),
        noticeMs,
        lastProject: unseen
            ? undefined
            : {
                  get: () => choices.get().project,
                  set: (project) => choices.set({ project }),
              },
        async attach(taskId, file) {
            const uri = outgoing.uri(file.id);
            // Another try would not bring it back.
            if (!uri) throw new ApiError("rejected");
            await attachToTask(taskId, { uri, name: file.name, mime: file.mime }, file.id);
        },
        // Also of a team that is not open: nothing else would ever say it.
        onFilesMissed: tellFilesMissed,
        onFilesDone: () => void outgoing.tidy(),
        onSaved: (item, id) => todos.captureSaved(item, id),
        onTaken: (item) => todos.captureTaken(item),
        onError,
    });
    /** Also what waits in quick capture is one, and it is shown among them. */
    const todos: Todos = createTodos({
        store,
        server: api && liveBase ? createTodoServer(api, teamId) : null,
        captured: () => capture.get().items,
        today: () => dateOf(Date.now()),
        onMade: (id, serverId) => void capture.forget(id, serverId).catch(onError),
        newId: () => Crypto.randomUUID(),
        noticeMs,
        onError,
    });
    await capture.open();
    await todos.open();
    let waiting = capture.get().items;
    capture.subscribe(() => {
        const { items } = capture.get();
        // Every letter that is typed there is told too.
        const same =
            items.length === waiting.length && items.every((one, at) => one === waiting[at]);
        waiting = items;
        if (!same) todos.captureChanged();
    });
    const profilePictures = createProfilePictures({
        store,
        api: liveBase ? api : null,
        teamId,
        onError,
    });
    await profilePictures.open();
    /** Set once there is a connection. */
    let report = () => {};
    const myProfile = createMyProfile({
        api: liveBase ? api : null,
        userId,
        people: profilePictures,
        onName: (name) => void session.rename(name).catch(onError),
        onChanged: () => report(),
    });
    const mentionGroups = createMentionGroups({ store, api: liveBase ? api : null });
    const teamProfiles = createTeamProfiles({
        store,
        api: liveBase ? api : null,
        teamId,
        onError,
    });
    const teamAdmin = createTeamAdmin({
        api: liveBase ? api : null,
        teamId,
        people: {
            change: profilePictures.change,
            remove: (userId) => {
                profilePictures.remove(userId);
                // Nor is their name offered after "@".
                teamAsked = null;
            },
        },
        teams: teamProfiles,
    });
    const projectProfiles = createProjectProfiles({ store, api: liveBase ? api : null, teamId });
    const chatProfiles = createChatProfiles({
        store,
        api: liveBase ? api : null,
        teamId,
        listed: (id) => chats.get().chats.some((chat) => chat.id === id),
    });
    const presence = createPresence();
    const asked = api;
    // Kept out of a release: `app.config.ts` refuses the switch there.
    const testFiles =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-files")
            : null;
    const pictures = createEmojiPictures({
        base: servers.api,
        token: (refused) => session.accessToken(refused),
        download,
        folder: emojiFolder,
        load: (url, name) => files.load(url, name, true),
        onError,
        ...testFiles?.TEST_PICTURES,
    });
    // "none", of the simulator check: the built-in pictures have not come yet.
    if (!testFiles || Settings.get("genosTestPictures") !== "none") await pictures.open();
    const viewChoices = createViewChoices({ store, teamId, onError });
    // Before any page can be opened: a page takes them as it starts.
    await viewChoices.open();
    const emoji = createEmoji({
        store,
        server:
            asked && liveBase
                ? {
                      team: () =>
                          asked.get(`/api/v2/team-emoji/?team_id=${encodeURIComponent(teamId)}`),
                      settings: () => asked.get("/api/v2/user/preferences/ui-settings/"),
                  }
                : null,
        onCatalog: (team, version) => void pictures.catalog(team, version),
        onError,
    });
    const inbox = createInbox({
        store,
        server: api && liveBase ? createInboxServer(api, teamId) : null,
        userId,
        teamId,
        onError,
    });
    // For the pictures, when the build has no servers.
    const testAgents =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-agent-work")
            : null;
    await testAgents?.fillWithTestAgents(store);
    const agents = createAgentBoard({
        store,
        api: testAgents?.testAgentsApi() ?? (api && liveBase ? api : null),
        teamId,
        onError,
    });
    await agents.open();
    const taskServer = api && liveBase ? createTaskServer(api, teamId, userId) : null;
    const tasks = createTasks({ store, server: taskServer, onError });
    // Asks of AI apps in chats for the pictures, when the check asks for them.
    const testChatAsks =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-chat-asks")
            : null;
    const chatAsks = createChatAsks({
        api: testChatAsks?.testChatAsksApi() ?? (api && liveBase ? api : null),
    });
    // Report and block for the pictures, when the check asks for them.
    const testSafety =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-safety")
            : null;
    // Its switches are for more than one part.
    const switched = api && liveBase ? askOnce(api, "/api/v2/runtime-config/") : null;
    const safety = createSafety({
        store,
        api: testSafety?.testSafetyApi() ?? switched,
        userId,
        teamId,
        known: unseen ? null : knownSafety,
        onError,
    });
    await safety.open();
    const blocked = () => safety.get().ids;
    const testTidy =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-tidy")
            : null;
    const tidyAnswers = createTidy({
        store,
        api: testTidy?.testTidyApi() ?? (api && liveBase ? api : null),
        teamId,
        onError,
    });
    const refusals = createRefusals();
    // Drafts of AI apps for the pictures, when the check asks for them.
    const testDrafts =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-app-drafts")
            : null;
    const testHint =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-title-hint")
            : null;
    const titleHint = createTitleHint(
        testHint?.testTitleHintApi() ?? (api && liveBase ? api : null)
    );
    /** The list of chats, once it is there. */
    let chatList: Chats | null = null;
    const appDrafts = createAppDrafts({
        store,
        isHere: (id) => !!chatList?.get().chats.some((chat) => chat.id === id),
        api: testDrafts?.testDraftsApi() ?? switched,
        undoMs: noticeMs,
        onError,
    });
    await appDrafts.open();
    const threadLinks = createThreadLinks({
        api: testDrafts?.testThreadApi() ?? (api && liveBase ? api : null),
        teamId,
        userId,
    });
    const find = findParts({
        store,
        api: api && liveBase ? api : null,
        teamId,
        userId,
        onError,
    });
    /** Not before the chats are open: they hold what was typed. */
    const createAskWith = (chats: Chats, server: AskOptions["server"]) =>
        createAsk({
            server,
            teamId,
            // Only the language: the server does not know "ja-JP".
            locale: () => appLocale(getLocales())?.languageCode ?? "en",
            draft: chats.get().drafts[ASK_DRAFT],
            keepDraft: (text) => chats.saveDraft(ASK_DRAFT, text),
            newId: () => Crypto.randomUUID(),
            onError,
        });
    const notes = createNotes({
        store,
        load: asked && liveBase ? (atOnce) => loadNotes(asked, teamId, userId, atOnce) : null,
        onError,
    });
    const decisions = createDecisions({
        store,
        api: liveBase ? (asked ?? null) : null,
        teamId,
        now: Date.now,
        onError,
    });
    const noteFolders = createNoteFolders({
        api: liveBase ? (asked ?? null) : null,
        teamId,
        userId,
        changed: () => notes.changed(),
        anew: () => notes.anew(),
        newId: () => Crypto.randomUUID(),
    });
    const noteActions = createNoteActions({
        api: liveBase ? (asked ?? null) : null,
        teamId,
        userId,
        changed: () => notes.changed(),
        newId: () => Crypto.randomUUID(),
    });
    // Kept out of a release: `app.config.ts` refuses the switch there.
    const testCalendar =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api
            ? await import("./test-calendar")
            : null;
    // Before the calendar is made: its copy is read once, at once.
    await testCalendar?.fillWithTestCalendar(store);
    const calendar = createCalendar({
        store,
        load:
            testCalendar?.testCalendarLoad() ??
            (asked && liveBase ? (now) => loadCalendar(asked, now) : null),
        onError,
    });
    // The copy is on the screen with the first drawing of the to-dos, so nothing moves under them.
    void calendar.open();
    const noteCopies = createNoteCopies({
        store,
        load:
            asked && liveBase ? (kind, id) => loadNoteCopy(asked, teamId, userId, kind, id) : null,
        drop: (addresses) => files.drop(addresses),
        onError,
    });
    keptNotes = noteCopies;
    const pagePictures = createPagePictures({ store, onError });
    /** With no server there is nothing to find. */
    let gifs: Data["gifs"] = async () => readGifs(null);
    const inTeam = {
        blocked,
        name: (id: string) => profilePictures.person(id)?.name,
    };
    if (!api || !liveBase) {
        // Kept out of a release: `app.config.ts` refuses the switch there.
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
            const {
                fillWithTestCapture,
                fillWithTestChatPages,
                fillWithTestChats,
                fillWithTestEmoji,
                fillWithTestFlags,
                fillWithTestInbox,
                fillWithTestNotes,
                fillWithTestPictures,
                fillWithTestProject,
                fillWithTestTasks,
                fillWithTestTodos,
                testRepeatAsk,
                testTaskPeople,
                testGifs,
            } = await import("./test-chats");
            gifs = testGifs;
            await fillWithTestChats(store, userId);
            const { TEST_BUILT_IN, TEST_PICTURES_VERSION } = await import("./test-files");
            await fillWithTestEmoji(store, TEST_BUILT_IN);
            // As after a sign-in. "none": they have not come yet.
            if (Settings.get("genosTestPictures") !== "none") {
                await pictures.catalog([], TEST_PICTURES_VERSION);
            }
            if (Settings.get("genosTestHuddle") && !unseen) {
                const { testHuddles } = await import("./test-huddles");
                startHuddles(userId, inTeam, await testHuddles(userId));
                refreshHuddles();
            }
            await fillWithTestCapture(capture);
            await fillWithTestInbox(store, userId);
            await testSafety?.fillWithTestReport(store);
            await fillWithTestFlags(store, userId);
            await fillWithTestTasks(store, userId);
            await fillWithTestTodos(store);
            await todos.open();
            tasks.people = () => testTaskPeople(userId);
            const repeats = testRepeatAsk();
            if (repeats) tasks.ask = repeats;
            await fillWithTestNotes(store);
            const { fillWithTestDecisions } = await import("./test-decisions");
            await fillWithTestDecisions(store);
            await fillWithTestPictures(store, userId);
            await fillWithTestProject(store, userId);
            await fillWithTestChatPages(store, userId);
            const { fillWithTestFind } = await import("./test-find");
            await fillWithTestFind(store);
            await profilePictures.open();
            const { chooseTestFiles, testShare } = await import("./test-files");
            await chooseTestFiles(outgoing);
            const shared: unknown = Settings.get("genosTestShare");
            if (shared) {
                const { setTestShare } = await import("@/features/share/share");
                setTestShare(testShare(shared));
            }
        }
        // For the pictures with several teams. The others are of a person with one.
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && Settings.get("genosTestTeams")) {
            await teams.refresh();
        }
        await emoji.open();
        await inbox.open();
        if (testSafety) {
            await safety.refresh();
            testSafety.fillWithTestRefusal(refusals);
        }
        if (testDrafts) await appDrafts.onConnected();
        const chats = createChats({ store, api: null, userId, teamId, blocked, onError });
        chatList = chats;
        await chats.open();
        const flags = createFlags({
            store,
            api: null,
            send: async () => null,
            connected: () => false,
            chats,
            onError,
        });
        await flags.open();
        let starter: Starter | null = null;
        let groupFinder: GroupFinder | null = null;
        let groups: Group[] = [];
        let ask: Ask | null = null;
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
            const {
                changeTestChat,
                goTestOffline,
                hearTestPeople,
                TEST_GROUPS,
                testStarter,
                testGroupFinder,
            } = await import("./test-chats");
            groups = TEST_GROUPS;
            goTestOffline(chats, inbox, tasks, todos, notes);
            changeTestChat(chats);
            hearTestPeople(presence);
            starter = testStarter();
            groupFinder = testGroupFinder();
            const { startTestAsk } = await import("./test-ask");
            ask = startTestAsk((server) => createAskWith(chats, server));
        }
        ask ??= createAskWith(chats, null);
        const askEnds = ask.end;
        const room = (channelId: string, at?: string) =>
            createRoom({
                channelId,
                at,
                store,
                api: null,
                catchUp: async () => true,
                userId,
                unread: unreadIn(chats, channelId),
                onError,
            });
        const thread = (channelId: string, rootId: string) =>
            createThread({
                channelId,
                rootId,
                store,
                api: null,
                catchUp: async () => true,
                onError,
            });
        const search = (refs: RefWords, channelId?: string) =>
            createSearch({ store, api: null, teamId, channelId, refs, blocked, onError });
        const linked: Data["linked"] = (channelId, link) =>
            findLinked({ store, api: null, channelId, kind: kindIn(chats, channelId), ...link });
        const nothing = async () => null;
        const chatMembers = createChatMembers({
            send: nothing,
            userId,
            read: async () => [],
            tell: () => {},
        });
        const chatPins = createChatPins({ store, api: null, send: nothing, myName: "", onError });
        const chatAdmin = createChatAdmin({ api: null, send: nothing, changed: async () => {} });
        const projectAdmin = createProjectAdmin({
            api: null,
            userId,
            changed: async () => {},
            renamed: () => {},
            read: async () => [],
            days: async () => null,
            tell: () => {},
        });
        return {
            store,
            teams,
            notSent: () => notSent(database),
            chats,
            presence,
            profilePictures,
            mentionGroups,
            teamProfiles,
            teamAdmin,
            myProfile,
            projectProfiles,
            projectAdmin,
            chatProfiles,
            chatPins,
            chatMembers,
            chatAdmin,
            starter,
            groupFinder,
            team: teamOf(starter),
            groups: async () => groups,
            addMembers: async ({ users }) => users.map((user) => user.userId),
            whenNotNotified,
            emoji,
            viewChoices,
            pictures,
            gifs,
            capture,
            titleHint,
            inbox,
            agents,
            flags,
            tasks,
            chatAsks,
            todos,
            calendar,
            notes,
            safety,
            tidy: tidyAnswers,
            refusals,
            appDrafts,
            threadLinks,
            noteCopies,
            pagePictures,
            noteFolders,
            noteActions,
            decisions,
            find,
            sync: null,
            reads: null,
            room,
            thread,
            search,
            linked,
            rooms,
            actions: createActions({ store, send: nothing, me, refresh: nothing }),
            ask,
            people: nothing,
            files,
            outgoing,
            userId,
            stop: () =>
                stopAll([
                    askEnds,
                    end,
                    () => teams.stop(),
                    () => presence.stop(),
                    () => profilePictures.stop(),
                    () => emoji.stop(),
                    () => pictures.stop(),
                    () => capture.stop(),
                    () => inbox.stop(),
                    () => flags.stop(),
                    () => tasks.stop(),
                    () => todos.stop(),
                    () => calendar.stop(),
                    () => notes.stop(),
                    () => safety.stop(),
                    () => appDrafts.stop(),
                    () => noteCopies.stop(),
                    () => pagePictures.stop(),
                    ...forgetChoices,
                    ...stopFiles,
                ]),
        };
    }

    /** Once a run: they change rarely, and the list of them asks again when it is opened. */
    let askedTeams = false;
    const askTeams = async () => {
        if (askedTeams) return;
        askedTeams = true;
        await teams.refresh().catch((error: unknown) => {
            askedTeams = false;
            onError(error);
        });
    };
    /** Once a run, after the first round: the database is brought back under its limit. */
    let trimmed = false;
    const tidy = async () => {
        if (trimmed || ended) return;
        trimmed = true;
        await store.trim(
            limitBeside(
                databases()
                    .filter((file) => file.place !== place)
                    .map((file) => file.bytes)
            ),
            [...rooms].map((room) => room.channelId)
        );
    };
    /** When the list and what the device had are up to date: what it does not have yet. */
    let rounds = 0;
    const catchUpAndOn = async (listed: Promise<void>) => {
        rounds += 1;
        await Promise.all([listed, sync.onConnected()]).finally(() => (rounds -= 1));
        if (unseen) return;
        await ahead.run();
        // So the first look at the to-dos has today's events, and nothing moves under them.
        await calendar.refreshIfOld();
        await tidy();
    };

    if (!unseen) startHuddles(userId, inTeam);
    const live: LiveConnection = new LiveConnection({
        connect: (token) => connectSocket(liveBase, account, token),
        token: () => session.accessToken(),
        onConnected: () => {
            presence.connected();
            void agents.onConnected();
            const listed = chats.onConnected();
            files.onConnected();
            void catchUpAndOn(listed).catch(onError);
            const captured = capture.onConnected();
            if (unseen) {
                void captured.finally(() => todos.flush());
                return void inbox.onConnected();
            }
            // After the inbox: a phone sends only a few requests to one server at once.
            const inboxed = inbox.onConnected().finally(() => flags.onConnected());
            // And after what was written in quick capture, so that the list has it once.
            void todos.onConnected(Promise.allSettled([captured, inboxed]));
            void inboxed
                // The device keeps whom the person blocked, so this can wait its turn.
                .finally(() => safety.refresh())
                .finally(() => appDrafts.onConnected())
                // Everything works without them.
                .finally(() => profilePictures.refresh())
                .finally(() => askTeams())
                // Last: nothing waits for it, and the catalog is large.
                .finally(() => emoji.refresh());
            void tasks.onConnected();
            void notes.onConnected();
            if (api) void reportZone(userId, api).catch(onError);
            // After the chats: a phone sends only a few requests to one server at once.
            void listed.catch(() => {}).then(refreshHuddles);
            rooms.forEach((room) => void room.onConnected());
            chatPins.onConnected();
            chatProfiles.onConnected();
        },
        onDropped: () => {
            presence.dropped();
            chats.onDropped();
            capture.onDropped();
            inbox.onDropped();
            tasks.onDropped();
        },
        onOffline: () => {
            chats.onOffline();
            inbox.onOffline();
            flags.onOffline();
            tasks.onOffline();
            todos.onOffline();
            notes.onOffline();
        },
        onEvent: (name, payload) => {
            // The message is stored first: the list counts unread ones from the store.
            void sync.onEvent(name, payload).catch(onError);
            chats.onEvent(name, payload);
            chatProfiles.onEvent(name, payload);
            chatPins.onEvent(name, payload);
            inbox.onEvent(name, payload);
            flags.onEvent(name, payload);
            tasks.onEvent(name, payload);
            todos.onEvent(name, payload);
            presence.onEvent(name, payload);
            // What the others are told of oneself is also how one's own choice to appear
            // offline, made on the web, reaches this phone.
            const me = profilePictures.person(userId);
            const about = payload as { userId?: unknown; status?: unknown } | null;
            if (name === "presence.changed" && me && about?.userId === userId) {
                const offlineForced = about.status === "offline";
                if (offlineForced !== !!me.offlineForced)
                    profilePictures.change(userId, { offlineForced });
            }
            safety.onEvent(name);
            if (!unseen) onHuddleEvent(name, payload);
        },
    });
    const reads = createReads({
        store,
        userId,
        send: (name, payload) => live.request(name, payload) as Promise<{ ok?: boolean } | null>,
        onError,
    });
    const chats = createChats({
        store,
        api,
        sendReads: () => reads.flush(),
        send: (name, payload) => live.request(name, payload),
        userId,
        teamId,
        subscribe: (channelId) =>
            void live.request("channel.subscribe", { channel_id: channelId }),
        blocked,
        onPreferences: heardOfNotices,
        onError,
    });
    chatList = chats;
    const stopWatchingBlocks = watchBlocks(safety, () => {
        void chats.refresh();
        void inbox.refresh();
    });
    const sync = createSync({
        store,
        api,
        send: (name, payload) => live.request(name, payload),
        userId,
        newId: () => Crypto.randomUUID(),
        upload: outgoing.upload,
        // What is on the screen, the newest screen first, then the chat list from the top.
        first: () => [
            ...[...rooms].reverse().map((room) => room.channelId),
            ...chats.get().chats.map((chat) => chat.id),
        ],
        here: (channelId) =>
            [...rooms].some((room) => room.channelId === channelId) ||
            chats.get().chats.some((chat) => chat.id === channelId),
        onOwn: (message) => void reads.wrote(message),
        // Unseen, nobody would read why: it stays in its chat as not sent, and is counted.
        onRefused: unseen
            ? undefined
            : filtered({
                  refusals,
                  draftOf: (field) => chats.get().drafts[field] ?? "",
                  saveDraft: (field, text) => chats.saveDraft(field, text),
                  remove: (correlationId) => store.removeUnsent(correlationId),
                  giveBackDraft: (field, draftId) => appDrafts.giveBack(field, draftId),
                  onError,
              }),
        onCaughtUp: (channelId) => void reads.caughtUp(channelId),
        onNotNotified: (value) => {
            const report = readNonMembers(value);
            if (report) unheard.forEach((listener) => listener(report));
        },
        onError,
    });
    // A chat that was started, or that someone wrote in again, is in the list a moment later.
    chats.subscribe(() => sync.listed());

    const chatPins = createChatPins({
        store,
        api,
        send: (name, payload) => live.request(name, payload),
        myName: account.name,
        onError,
    });

    const ahead = createAhead({
        chats: () => chats.get().chats,
        store,
        catchUp: sync.catchUp,
        tasks: taskServer ?? undefined,
        notes: async () => {
            const lists = await notes.fresh(FRESH_NOTES_MS);
            if (lists && !ended) return noteCopies.ahead(lists, notes.get().asOf ?? 0);
        },
        pictures: files.ahead,
        onError,
    });

    const flags = createFlags({
        store,
        api,
        send: (name, payload) => live.request(name, payload),
        connected: () => live.connected,
        chats,
        onError,
    });

    await reads.open();
    await emoji.open();
    await chats.open();
    await inbox.open();
    await flags.open();
    live.start();
    report = () => live.report();
    const ask = createAskWith(chats, {
        api,
        open: createStreams({
            base: servers.api!,
            open: openStream,
            token: (options) => session.accessToken(options),
        }),
    });
    // The system stops a sleeping app's connection without telling it.
    const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") {
            live.start();
            // A change may have been allowed on the web meanwhile.
            void ask.check();
        } else if (state === "background") {
            // Kept on the device at least: the app may not wake up again.
            void reads.flush();
            inbox.releaseAnswers();
            // During a call the app stays awake, and hears who comes and goes.
            afterCall(() => {
                if (AppState.currentState === "background") live.stop();
            });
        }
    });
    const stop = () =>
        stopAll([
            () => ask.end(),
            end,
            () => teams.stop(),
            () => ahead.stop(),
            () => sync.stop(),
            () => chats.stop(),
            () => presence.stop(),
            () => profilePictures.stop(),
            () => emoji.stop(),
            () => pictures.stop(),
            () => reads.stop(),
            () => capture.stop(),
            () => inbox.stop(),
            () => flags.stop(),
            () => tasks.stop(),
            () => todos.stop(),
            () => calendar.stop(),
            () => notes.stop(),
            () => safety.stop(),
            () => appDrafts.stop(),
            stopWatchingBlocks,
            () => noteCopies.stop(),
            () => pagePictures.stop(),
            () => subscription.remove(),
            () => live.stop(),
            ...forgetChoices,
            ...stopFiles,
        ]);
    const room = (channelId: string, at?: string) =>
        createRoom({
            channelId,
            at,
            store,
            api,
            catchUp: sync.catchUp,
            userId,
            unread: unreadIn(chats, channelId),
            onError,
        });
    const thread = (channelId: string, rootId: string) =>
        createThread({ channelId, rootId, store, api, catchUp: sync.catchUp, onError });
    const search = (refs: RefWords, channelId?: string) =>
        createSearch({ store, api, teamId, channelId, refs, blocked, onError });
    const linked: Data["linked"] = (channelId, link) =>
        findLinked({ store, api, channelId, kind: kindIn(chats, channelId), ...link });
    const actions = createActions({
        store,
        send: (name, payload) => live.request(name, payload),
        me,
        refresh: sync.catchUp,
    });
    const from = api;
    const people = (channelId: string) => peopleOf(from, channelId, userId, onError);
    const starter = createStarter({ api: from, teamId, userId });
    // Each app tells the person it added; the server's join does not.
    const tell = (report: NonMembers, added: string[]) =>
        added.forEach((receiver) => {
            const notice = addedNotice(teamId, { userId, name: account.name }, report, receiver);
            void from.post("/api/v2/inbox/", notice).catch(onError);
        });
    const chatAdmin = createChatAdmin({
        api,
        send: (name, payload) => live.request(name, payload).catch(() => null),
        changed: async (channelId, inList) => {
            if (inList) void chats.refresh().catch(onError);
            await chatProfiles.reread(channelId).catch(onError);
        },
    });
    const projectAdmin = createProjectAdmin({
        api,
        userId,
        changed: async (projectId, inLists) => {
            if (inLists) {
                void tasks.refresh("projects");
                void tasks.refresh(`project:${projectId}`);
                // Its chat has its name and its picture, and goes from the list with it.
                void chats.refresh().catch(onError);
            }
            // The page of its chat has the same people.
            chatProfiles.onConnected();
            await projectProfiles.reread(projectId).catch(onError);
        },
        renamed: (projectId, title) => {
            const chat = chats.get().chats.find((one) => one.projectId === projectId);
            if (!chat) return;
            // As the web app renames one. It has the name already: this tells who is there now.
            const payload = { channel_id: chat.id, channel_kind: chat.kind, title };
            void live.request("channel.update", payload).catch(() => null);
        },
        read: async (projectId) => {
            const answer = await projectProfiles.load(projectId);
            return answer && answer !== "gone" ? answer.members.map((one) => one.userId) : [];
        },
        days: async (projectId) => {
            const answer = await projectProfiles.load(projectId);
            return answer && answer !== "gone" ? answer.workingDays : null;
        },
        tell: ({ id, name }, users) =>
            tell(
                { scope: "project", scopeId: String(id), scopeName: name, users, canAdd: true },
                users.map((user) => user.userId)
            ),
    });
    const chatMembers = createChatMembers({
        send: (name, payload) => live.request(name, payload).catch(() => null),
        userId,
        read: async (channelId) => {
            const answer = await chatProfiles.load(channelId);
            return answer && answer !== "gone"
                ? (answer.members ?? []).map((one) => one.userId)
                : [];
        },
        tell: ({ id, name }, users) =>
            tell(
                { scope: "channel", scopeId: id, scopeName: name, users, canAdd: true },
                users.map((user) => user.userId)
            ),
    });
    const addMembers = async (report: NonMembers) => {
        const ids = report.users.map((user) => user.userId);
        let failed: string[] = [];
        if (report.scope === "project") {
            for (const id of ids) {
                await from
                    .post("/api/v2/project/join/", {
                        team_id: teamId,
                        project_id: Number(report.scopeId),
                        attendee_id: id,
                    })
                    .catch((error: unknown) => {
                        onError(error);
                        failed.push(id);
                    });
            }
        } else {
            const ack = (await live
                .request("channel.member.add", { channel_id: report.scopeId, user_ids: ids })
                .catch(() => null)) as { ok?: boolean } | null;
            if (!ack?.ok) failed = ids;
        }
        tell(
            report,
            ids.filter((id) => !failed.includes(id))
        );
        return failed;
    };
    return {
        store,
        teams,
        async notSent() {
            const found = await notSent(database);
            if (found.waiting) return found;
            // One's own message is told as read once the chat is caught up: that waits too.
            if (rounds) return { ...found, waiting: 1 };
            await reads.keep();
            return notSent(database);
        },
        chats,
        presence,
        profilePictures,
        mentionGroups,
        teamProfiles,
        teamAdmin,
        myProfile,
        projectProfiles,
        projectAdmin,
        chatProfiles,
        chatPins,
        chatMembers,
        chatAdmin,
        starter,
        groupFinder: createGroupFinder({
            api: from,
            teamId,
            me: { userId, name: me.userName },
        }),
        team: teamOf(starter),
        groups: async () => readGroups(await from.get(GROUPS_PATH, { team_id: teamId })),
        addMembers,
        whenNotNotified,
        emoji,
        viewChoices,
        pictures,
        gifs: async (query, offset) =>
            readGifs(
                await from.get(GIF_PATH, {
                    q: query || undefined,
                    offset,
                    limit: String(GIF_PAGE),
                })
            ),
        capture,
        titleHint,
        inbox,
        agents,
        flags,
        tasks,
        chatAsks,
        todos,
        calendar,
        notes,
        safety,
        tidy: tidyAnswers,
        refusals,
        appDrafts,
        threadLinks,
        noteCopies,
        pagePictures,
        noteFolders,
        noteActions,
        decisions,
        find,
        sync,
        reads,
        room,
        thread,
        search,
        linked,
        rooms,
        actions,
        ask,
        people,
        files,
        outgoing,
        userId,
        stop,
    };
}

export function startData(account: OpenAccount): Promise<Data | null> {
    if (running) return running;
    lastAccount = account;
    show({ status: "starting" });
    const mine = start(account).catch((error: unknown) => {
        log.error("data.start_failed", { name: (error as Error).name });
        if (running === mine) {
            running = null;
            // The app still opens, and says that the data could not be read.
            choices.skip();
        }
        return null;
    });
    running = mine;
    void mine.then((data) => {
        // Not when the person signed out while it was starting.
        if (data ? running === mine : running === null) {
            show(data ? { status: "ready", data } : { status: "failed" });
            if (data && servers.live) others.lookSoon(account, placeOf(account));
        }
    });
    return mine;
}

/** After a failed start, such as a full device. */
export function retryData(): void {
    if (lastAccount) void startData(lastAccount);
}

/**
 * Ends the connection and everything that is sent or asked for. What is on the device stays, also
 * what waits to be sent: `startData` goes on with it.
 */
export function pauseData(): Promise<void> {
    const ended = Promise.all([endOpen(), others.stop()]).then(() => {});
    paused = ended;
    return ended;
}

/**
 * Before another team opens. The same as a pause, but what waits to be sent in this team goes on
 * its way unseen, soon after the other one is open.
 */
export function leaveTeam(): Promise<void> {
    return endOpen();
}

/** What is not sent yet, by team, of the teams that are not open. */
export const useNotSent = (): ReadonlyMap<string, number> =>
    useSyncExternalStore(others.subscribe, others.get);

/** Whether a team was opened on this phone before, so that it opens without a connection too. */
export function hasCopy(account: OpenAccount, teamId: string): boolean {
    const place = placeOf(account, teamId);
    return databases().some((file) => file.place === place);
}

function endOpen(): Promise<void> {
    const current = running;
    if (current) {
        running = null;
        show({ status: "starting" });
        paused = current
            .then(async (data) => {
                knownTeams = data?.teams.get() ?? null;
                knownSafety = data?.safety.get() ?? null;
                // What was read in the last half second is only in memory.
                await data?.reads?.keep();
                await data?.stop();
            })
            .catch((error: unknown) =>
                log.error("data.pause_failed", { name: (error as Error).name })
            );
    }
    return paused;
}

/** Once the team that is opening is there, or could not be opened. */
export function whenStarted(): Promise<void> {
    return new Promise((resolve) => {
        const look = () => {
            if (shown.status === "starting" && session.state.status === "signed-in") return;
            stop();
            leave();
            resolve();
        };
        const stop = subscribe(look);
        const leave = session.subscribe(look);
        look();
    });
}

/** How long a sign-out waits for an answer that could still be taken back. */
const LAST_SEND_MS = 3000;

/** Before a sign-out: after it there is no way to send, and the device forgets. */
export async function sendHeldAnswers(): Promise<void> {
    const sent = openData()?.inbox.releaseAnswers();
    if (!sent) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<void>((resolve) => (timer = setTimeout(resolve, LAST_SEND_MS)));
    await Promise.race([sent, enough]);
    clearTimeout(timer);
}

async function removeData(): Promise<void> {
    stopHuddles();
    await paused;
    const current = running;
    running = null;
    lastAccount = null;
    knownTeams = null;
    knownSafety = null;
    show({ status: "starting" });
    // Each also when the one before failed. A failure stays one, so the next start clears again.
    try {
        await stopAll([async () => (await current)?.stop(), () => others.stop()]);
    } finally {
        others.forget();
        // Last, so that a start that was still under way has not opened them again.
        choices.close();
        try {
            deleteMessageFiles();
        } finally {
            await removeDatabases();
        }
    }
}

// Runs at sign-out, at a new sign-in, and to finish a clearing that was interrupted.
session.addWiper(removeData);
