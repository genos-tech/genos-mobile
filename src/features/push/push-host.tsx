/**
 * Notifications while somebody is signed in. It draws nothing: the permission question is the
 * system's, and a notification is shown by iOS.
 *
 * The question is asked at the first chat the person opens, not at the start: by then it is clear
 * what it would be about. Signing out forgets the phone, also with no network: the key is removed,
 * and the server's registration ends with the session.
 */
import * as Notifications from "expo-notifications";
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, AppState, Settings } from "react-native";

import { useChatsAsOf, useUnreadChats } from "@/features/chats/use-chats";
import { heardOfCall } from "@/features/huddle/huddle";
import { useInboxAsOf, useInboxCount } from "@/features/inbox/use-inbox";
import { arrived } from "@/features/links/arrival";
import { openScreen } from "@/features/links/open-screen";
import { api, session } from "@/features/session/session";
import { useOffline } from "@/features/tasks/use-tasks";
import { openInItsTeam } from "@/features/teams/open-in-team";
import { useDataState } from "@/features/data/data";
import { useLanguage, useMessages } from "@/i18n";
import { deviceId } from "@/platform/device-id";
import { log } from "@/platform/log";
import { phoneCalls } from "@/platform/phone-calls";
import { phone, pushBuilt } from "@/platform/push";
import { pushReplies } from "@/platform/push-replies";
import { isSoundTry } from "@/platform/push-sound";
import { servers } from "@/platform/servers";
import { useTestPress } from "@/platform/test-press";
import type { OpenAccount } from "@shared/session";

import {
    HEARTBEAT_MS,
    HEARTBEAT_PATH,
    isCall,
    isOnScreen,
    linkOf,
    register,
    surfaceOf,
    teamOf,
} from "./push";
import { forgetReplies, takeReplies, tookUnsent } from "./replies";
import { setWaitingComments, toCommentField } from "./waiting-comments";

// Sign-out, a new sign-in, and a clearing that was interrupted.
session.addWiper(() => phone.forget());
session.addWiper(() => phoneCalls.forget());
// Nothing of one person is shown to the next.
session.addWiper(async () => {
    forgetReplies();
    setWaitingComments([]);
});

const failed = (event: string) => (error: unknown) =>
    log.warn(event, { name: (error as Error).name });

/** When the app was started: nothing was asked of the server before that. */
const STARTED = Date.now();

/** Whether the app is in front, and since when it is, or was. */
function useInFront(): { front: boolean; since: number } {
    // "inactive" is the app under a system alert or the control centre: still in front.
    const [state, setState] = useState(() => ({
        front: AppState.currentState !== "background",
        since: STARTED,
    }));
    useEffect(() => {
        const subscription = AppState.addEventListener("change", (next) =>
            setState((was) => {
                const front = next !== "background";
                if (front === was.front) return was;
                return { front, since: front ? Date.now() : was.since };
            })
        );
        return () => subscription.remove();
    }, []);
    return state;
}

export function PushHost({ account }: { account: OpenAccount }) {
    return pushBuilt ? <Push account={account} /> : null;
}

function Push({ account }: { account: OpenAccount }) {
    const path = usePathname();
    const { front, since } = useInFront();
    const language = useLanguage();
    const { userId, teamId } = account;

    /** Takes the answers that wait into the open team, and says which. */
    const taking = useRef(async (): Promise<string[]> => []);

    // A notification that arrives while the app is open.
    const onScreen = useRef(path);
    useEffect(() => {
        onScreen.current = path;
    }, [path]);
    useEffect(() => {
        Notifications.setNotificationHandler({
            handleNotification: async (notification) => {
                const { identifier, content } = notification.request;
                const { data } = content;
                if (isSoundTry(data)) {
                    return {
                        shouldShowBanner: false,
                        shouldShowList: false,
                        shouldPlaySound: true,
                        shouldSetBadge: false,
                    };
                }
                const call = isCall(data);
                // The app's own card says who calls. The notification still brings the sound.
                if (call) heardOfCall();
                const show =
                    !call &&
                    !(await tookUnsent(identifier, taking.current)) &&
                    !isOnScreen(data, onScreen.current);
                return {
                    shouldShowBanner: show,
                    shouldShowList: show,
                    shouldPlaySound: show || call,
                    // The open app writes its own number. The notification's was counted when
                    // it was sent: it may count what is being read right now.
                    shouldSetBadge: false,
                };
            },
        });
        return () => Notifications.setNotificationHandler(null);
    }, []);

    // An answer typed in a notification. The native part sends it, also with the app closed.
    const t = useMessages();
    const words = t.push;
    const { someone } = t.huddle.people;
    useEffect(() => {
        if (servers.api) pushReplies.offer(servers.api, words);
    }, [words]);
    useTestPress(
        "notification",
        // Written out, so that a release does not hold it.
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1"
            ? async () => {
                  const { sendTestNotification } = await import("./test-notification");
                  await sendTestNotification(words);
              }
            : null
    );
    const data = useDataState();
    const ready = data.status === "ready" ? data.data : null;
    const sync = ready?.sync ?? null;
    const tasks = ready?.tasks;
    const chats = ready?.chats;
    // A comment that waits is tried again when the connection is back.
    const offline = useOffline();
    useEffect(() => {
        if (!sync || !tasks || !chats) return;
        const comments = {
            post: (id: string, body: unknown[], correlationId: string) =>
                tasks.commentOnce(id, body, correlationId),
            refused: (id: string, text: string) =>
                new Promise<void>((done, failed) => {
                    // Written when the alert is closed: under it nobody types, and a field that
                    // is being typed into would write over it.
                    const keep = () => toCommentField(chats, id, text).then(done, failed);
                    const { title, refused } = t.tasks.notSent;
                    Alert.alert(title, `${refused}\n\n${text}`, [
                        { text: t.chat.close, style: "cancel", onPress: () => void keep() },
                        {
                            text: t.chat.thread.openTask,
                            onPress: () =>
                                void keep().then(() => openScreen({ screen: "task", id })),
                        },
                    ]);
                }),
            waits: setWaitingComments,
        };
        const take = () => takeReplies({ from: pushReplies, sync, comments, teamId });
        taking.current = take;
        if (front) take().catch(failed("push.replies_failed"));
        return () => {
            taking.current = async () => [];
        };
    }, [front, offline, sync, tasks, chats, teamId, t]);

    // A tap, also the one that started the app.
    const response = Notifications.useLastNotificationResponse();
    useEffect(() => {
        if (!response) return;
        // Of the notification's own buttons only a tap on it leads anywhere.
        if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
            Notifications.clearLastNotificationResponse();
            return;
        }
        // After this render: the router takes nothing before its first one is done.
        const timer = setTimeout(() => {
            const { data } = response.notification.request.content;
            const link = linkOf(data);
            // Taken once: not again at the next sign-in.
            Notifications.clearLastNotificationResponse();
            if (!link) return;
            arrived();
            openInItsTeam(link, { named: teamOf(data) });
        });
        return () => clearTimeout(timer);
    }, [response]);

    // At each start and return: the phone's address can change, and so can the permission.
    const [reachedChat, setReachedChat] = useState(false);
    if (!reachedChat && path.startsWith("/chat/")) setReachedChat(true);
    useEffect(() => {
        if (!front || !api) return;
        // The pictures of the simulator check would have the question over them.
        const picturing =
            process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && Settings.get("genosTestPath");
        const ask = reachedChat && !picturing;
        let current = true;
        const client = api;
        deviceId()
            .then((id) =>
                register({
                    api: client,
                    phone,
                    teamId,
                    deviceId: id,
                    language,
                    ask,
                    rings: () => phoneCalls.offer(servers.api ?? "", someone),
                    still: () => current && session.state.status === "signed-in",
                })
            )
            .catch(failed("push.register_failed"));
        return () => {
            current = false;
        };
    }, [front, reachedChat, userId, teamId, language, someone]);

    // What the person is looking at, while the app is in front.
    const surface = surfaceOf(path);
    useEffect(() => {
        if (!front || !api) return;
        const client = api;
        const beat = () =>
            void deviceId()
                .then((id) => client.post(HEARTBEAT_PATH, { device_id: id, surface }))
                .catch(failed("push.heartbeat_failed"));
        beat();
        const timer = setInterval(beat, HEARTBEAT_MS);
        return () => clearInterval(timer);
    }, [front, surface, userId]);
    useEffect(() => {
        if (front || !api || session.state.status !== "signed-in") return;
        const client = api;
        // Or the server would take the phone for looked at for another minute and a half.
        deviceId()
            .then((id) => client.delete(HEARTBEAT_PATH, undefined, { device_id: id }))
            .catch(failed("push.heartbeat_failed"));
    }, [front]);

    // The icon says what the tabs say. While the app is closed, the notification brings the number,
    // and it stays until the server has answered both lists again: before that the tabs show the
    // copy kept on the device, which is older than the notification.
    const count = useUnreadChats() + useInboxCount();
    const chatsAsOf = useChatsAsOf();
    const inboxAsOf = useInboxAsOf();
    const current = Math.min(chatsAsOf ?? 0, inboxAsOf ?? 0) >= since;
    // Written after each answer too: the notification's number may be on the icon.
    useEffect(() => {
        if (current) phone.setBadge(count).catch(failed("push.badge_failed"));
    }, [current, count, chatsAsOf, inboxAsOf]);

    return null;
}
