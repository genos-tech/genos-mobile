/**
 * Lets the simulator job open a screen it cannot tap its way to, to take its picture. Only in a
 * build with the simulator check, which a release refuses, and only these screens.
 */
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { Settings } from "react-native";

import { useOpenFile } from "@/features/files/use-files";
import { openCall } from "@/features/huddle/huddle";
import { markScreenOpened } from "@/platform/simulator-check";

const SCREENS = [
    "/account",
    "/notification-sound",
    "/blocked",
    "/chat/test-chat-1",
    "/ask",
    "/capture",
    "/capture?kind=todo",
    "/calendar",
    "/event?id=test-event-1",
    "/earlier-questions",
    "/chat/test-chat-2",
    // The pages of a direct chat, a project's, a group, one of 200, several people, an archived one.
    "/chat/test-chat-1/profile",
    "/chat/test-chat-2/profile",
    "/chat/test-chat-4/profile",
    "/chat/test-chat-6/profile",
    "/chat/test-chat-people/profile",
    "/chat/test-chat-old/profile",
    "/chat/test-chat-old",
    "/chat/test-chat-2/pinned",
    // A group of one's own, and what is changed from its page.
    "/chat/test-chat-own/profile",
    "/edit-group?chat=test-chat-own",
    "/delete-group?chat=test-chat-own",
    "/add-people?chat=test-chat-4",
    "/add-people?chat=test-chat-people",
    "/chat/test-chat-4/pinned",
    // A huddle: the window before it, and the call itself.
    "/huddle?chat=test-chat-1",
    "/huddle?chat=test-chat-4&join=1",
    "/call",
    // Over the call: its people, and the tasks and notes on it.
    "/call-people",
    "/call-things",
    "/huddle-settings",
    "/chat/test-chat-4",
    "/flagged",
    "/inbox",
    "/inbox?view=agents",
    "/inbox?view=updates",
    "/genos-report/test-inbox-6",
    "/genos-report/test-inbox-16",
    "/join-team",
    "/new-chat",
    "/find-groups",
    // As the device has them: a note and a page note.
    "/note/test-note-1?kind=personal",
    "/note/test-note-2?kind=personal",
    "/notes",
    "/notes/decisions",
    "/notes/mine?folder=2",
    "/move-folder?id=2",
    "/move-note?id=test-note-2",
    "/notes/team",
    "/notes/task",
    "/notes/task?project=1",
    "/notes/task?project=1&milestone=180",
    "/notes/chat",
    "/search?scope=all",
    "/search?scope=chats",
    "/search?scope=tasks",
    "/search?scope=people",
    "/project/1",
    "/project/1/profile",
    "/new-milestone?project=1&sprint=1",
    "/edit-project?project=1",
    "/add-people?project=1",
    // Without a reminder, and with one that is set.
    "/remind?messageId=test-chat-2-0",
    "/remind?messageId=test-chat-2-2",
    "/task/test-task-214",
    // At one comment, one's own and another's.
    "/task/test-task-214?commentId=1",
    "/task/test-task-214?commentId=2",
    "/task/test-task-214?commentId=3",
    // With parts, and with notes.
    "/todo?id=2",
    "/todo?id=6",
    "/remind?todoId=1",
    "/todo-tags",
    "/todo-tag?id=2",
    "/todo-repeats",
    // A new repeating to-do, a weekly one, and a paused one that ends.
    "/todo-repeat",
    "/todo-repeat?id=1",
    "/todo-repeat?id=2",
    // A milestone, for its star.
    "/task/test-task-180",
    // A task that repeats or could: its sheet, and the list with its mark.
    "/task-repeat?id=test-task-214",
    "/task/test-task-214/description?projectId=1",
    "/tasks",
    "/chat/test-chat-2/thread/test-chat-2-2",
    // At one message, as from the search.
    "/chat/test-chat-2?messageId=test-chat-2-2",
    "/chat/test-chat-2/thread/test-chat-2-2?messageId=test-chat-2-2-1",
    // A thread outside a project, where a reply can also go to the chat.
    "/chat/test-chat-1/thread/test-chat-1-last",
    "/person/Ben%20Okafor",
    "/person/%E9%AB%98%E6%A9%8B%20%E5%81%A5%E4%B8%80",
    // One's own page, and what is changed from it.
    "/person/test-user",
    "/status",
    "/edit-profile",
    "/edit-team",
    "/invite",
    "/group/7?name=design",
    "/team",
    // With a picture and a file chosen for its next message.
    "/chat/test-chat-3",
    // A group, where messages of one person in a row are together.
    "/chat/test-chat-8",
] as const;

/** What is opened out of the chat, over it: the address of the file and its name. */
const FILES = {
    picture: ["/media/test-chat-kiosks.png", "kiosk-versions.png"],
    file: ["/media/test-chat-hours.pdf", "opening-hours.pdf"],
} as const;

export function useTestPath(signedIn: boolean) {
    const openFile = useOpenFile();
    const latest = useRef(openFile);
    useEffect(() => {
        latest.current = openFile;
    }, [openFile]);
    useEffect(() => {
        if (!signedIn || process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1") return;
        const path: unknown = Settings.get("genosTestPath");
        const file = (["picture", "file"] as const).find((one) => path === `/open-${one}`);
        const screen = file ? "/chat/test-chat-2" : SCREENS.find((one) => one === path);
        if (!screen) return;
        // After the tabs are up, as if the person had opened it from there.
        const timers = [setTimeout(go, 1000)];
        // A picture of the store shows a task or a project under the tab it is opened from.
        let ofTasks =
            String(Settings.get("genosTestStore")) === "1" && /^\/(task|project)\//.test(screen);
        function go() {
            // The call's screen closes when there is no call yet. It covers everything, and the web
            // part does not go on loading while it is covered, so the job would wait in vain.
            const early = !openCall()?.get() || Settings.get("genosWebPart") !== "ready";
            const ofCall = screen!.startsWith("/call");
            if (ofCall && early) return void timers.push(setTimeout(go, 250));
            if (ofTasks) {
                ofTasks = false;
                router.navigate("/tasks");
                return void timers.push(setTimeout(go, 1000));
            }
            if (!ofCall || screen === "/call") return router.push(screen!);
            router.push("/call");
            timers.push(setTimeout(() => router.push(screen!), 1000));
        }
        if (file) {
            const [address, name] = FILES[file];
            const open = () =>
                void latest.current(address, name).then(() => markScreenOpened(file));
            timers.push(setTimeout(open, 4000));
        }
        return () => timers.forEach(clearTimeout);
    }, [signedIn]);
}
