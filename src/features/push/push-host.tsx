/**
 * Notifications while somebody is signed in. It draws nothing: the permission question is the
 * system's, and a notification is shown by iOS.
 *
 * The question is asked at the first chat the person opens, not at the start: by then it is clear
 * what it would be about. Signing out forgets the phone, also with no network: the key is removed,
 * and the server's registration ends with the session.
 */
import * as Crypto from "expo-crypto";
import * as Notifications from "expo-notifications";
import { router, usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Settings } from "react-native";

import { openData, whenStarted } from "@/features/data/data";
import { useChatsAsOf, useUnreadChats } from "@/features/chats/use-chats";
import { useInboxAsOf, useInboxCount } from "@/features/inbox/use-inbox";
import { openScreen } from "@/features/links/open-address";
import { api, session } from "@/features/session/session";
import { whenSettled } from "@/features/teams/change-team";
import { useChangeTeam } from "@/features/teams/choose-team";
import { otherTeamOf } from "@/features/teams/team-of-link";
import { useLanguage } from "@/i18n";
import { keyStore } from "@/platform/key-store";
import { log } from "@/platform/log";
import { phone, pushBuilt } from "@/platform/push";
import type { AppLink } from "@shared/links";
import { isOpen, type OpenAccount } from "@shared/session";

import {
    HEARTBEAT_MS,
    HEARTBEAT_PATH,
    isOnScreen,
    linkOf,
    register,
    surfaceOf,
    teamOf,
} from "./push";

// Sign-out, a new sign-in, and a clearing that was interrupted.
session.addWiper(() => phone.forget());

const failed = (event: string) => (error: unknown) =>
    log.warn(event, { name: (error as Error).name });

const DEVICE_ID = "genosDeviceId";

async function readDeviceId(): Promise<string> {
    const kept = await keyStore.get(DEVICE_ID);
    if (kept) return kept;
    const made = Crypto.randomUUID();
    await keyStore.set(DEVICE_ID, made);
    return made;
}

let readId: Promise<string> | null = null;

/** A number of this installation: the registration and the heartbeats say the same one. */
function deviceId(): Promise<string> {
    // Read once: two that ask at the same time must not make two.
    readId ??= readDeviceId().catch((error: unknown) => {
        readId = null;
        throw error;
    });
    return readId;
}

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

/** For an effect that must not run again when it changes. */
function useLatest<T>(value: T) {
    const latest = useRef(value);
    useEffect(() => {
        latest.current = value;
    }, [value]);
    return latest;
}

function openLink(link: AppLink) {
    if (link.screen === "chat" && link.threadId) {
        router.push(`/chat/${link.id}/thread/${link.threadId}`);
    } else openScreen(link);
}

export function PushHost({ account }: { account: OpenAccount }) {
    return pushBuilt ? <Push account={account} /> : null;
}

function Push({ account }: { account: OpenAccount }) {
    const path = usePathname();
    const { front, since } = useInFront();
    const language = useLanguage();
    const { userId, teamId } = account;

    // A notification that arrives while the app is open.
    const onScreen = useRef(path);
    useEffect(() => {
        onScreen.current = path;
    }, [path]);
    useEffect(() => {
        Notifications.setNotificationHandler({
            handleNotification: async (notification) => {
                const show = !isOnScreen(notification.request.content.data, onScreen.current);
                return {
                    shouldShowBanner: show,
                    shouldShowList: show,
                    shouldPlaySound: show,
                    // The open app writes its own number. The notification's was counted when
                    // it was sent: it may count what is being read right now.
                    shouldSetBadge: false,
                };
            },
        });
        return () => Notifications.setNotificationHandler(null);
    }, []);

    // A tap, also the one that started the app.
    const response = Notifications.useLastNotificationResponse();
    const change = useLatest(useChangeTeam());
    useEffect(() => {
        if (!response) return;
        // After this render: the router takes nothing before its first one is done.
        const timer = setTimeout(() => {
            const { data } = response.notification.request.content;
            const link = linkOf(data);
            // Taken once: not again at the next sign-in.
            Notifications.clearLastNotificationResponse();
            if (link) void follow(link, teamOf(data)).catch(failed("push.tap_failed"));
        });
        return () => clearTimeout(timer);

        async function follow(link: AppLink, named: unknown): Promise<void> {
            // What is opened while the team changes would go with its screens.
            await whenSettled();
            await whenStarted();
            const { state } = session;
            const open = openData();
            if (state.status !== "signed-in" || !isOpen(state.account)) return;
            const here = state.account.teamId;
            const other = open && (await otherTeamOf({ link, named, here, data: open, api }));
            if (open && other) {
                const name = open.teams.get()?.find((team) => team.id === other)?.name ?? "";
                const result = await change.current(open.teams, other, name);
                // Another change came in between.
                if (result === "busy") return follow(link, named);
                if (result !== "changed") return;
            }
            openLink(link);
        }
    }, [response, change]);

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
                    still: () => current && session.state.status === "signed-in",
                })
            )
            .catch(failed("push.register_failed"));
        return () => {
            current = false;
        };
    }, [front, reachedChat, userId, teamId, language]);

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
