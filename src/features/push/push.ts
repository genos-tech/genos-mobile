/**
 * What the app does about notifications: registers this phone, says what the person is looking
 * at, and knows where a tapped notification leads.
 */
import type { Phone } from "@/platform/push";
import { toRoute } from "@/features/links/to-route";
import type { Api } from "@shared/api";
import { type AppLink, parseLink } from "@shared/links";

export const PUSH_PATH = "/api/v2/app/push/";
export const HEARTBEAT_PATH = "/api/v2/user/presence/heartbeat/";
/** The server forgets what a device looks at after 90 seconds without word. */
export const HEARTBEAT_MS = 45_000;

export type Registration = "registered" | "off" | "not-asked" | "refused";

/**
 * Tells the server how to reach this phone. `ask`: this is a moment to ask for the permission.
 * Nobody is asked while the server sends no notifications.
 */
export async function register({
    api,
    phone,
    teamId,
    deviceId,
    language,
    ask,
    rings = async () => "",
    still,
}: {
    api: Pick<Api, "get" | "post" | "delete">;
    phone: Phone;
    teamId: string;
    deviceId: string;
    language: string;
    ask: boolean;
    /** Apple's address for calls to this phone. "": they come as a notification. */
    rings?: () => Promise<string>;
    /** False once the person signed out: then nothing more is done. */
    still: () => boolean;
}): Promise<Registration> {
    let permission = await phone.permission();
    if (permission === "denied") {
        // Switched off in the Settings of iOS: while the server has this phone, it sends here and
        // not to the web app installed on it, and nothing is shown.
        await api.delete(PUSH_PATH);
        return "refused";
    }
    if (permission === "undetermined" && !ask) return "not-asked";
    const answer = await api.get<{ enabled?: unknown } | null>(PUSH_PATH);
    if (answer?.enabled !== true || !still()) return "off";
    if (permission === "undetermined") permission = await phone.ask();
    if (permission !== "granted" || !still()) return "refused";
    const address = await phone.address();
    // Not after a sign-out: a key made now would stay on the phone.
    if (!still()) return "off";
    const key = await phone.key();
    if (!still()) return "off";
    const voip = await rings().catch(() => "");
    if (!still()) return "off";
    await api.post(PUSH_PATH, {
        token: address.token,
        environment: address.environment,
        bundle_id: address.bundleId,
        key,
        device_id: deviceId,
        language,
        // This version shows huddles, so it is told of them. One without them never is.
        calls: true,
        voip_token: voip,
        // Team ids of a test session are not ids.
        ...(/^[0-9a-f-]{36}$/i.test(teamId) ? { team_id: teamId } : {}),
    });
    return "registered";
}

/** An AI app did something that has no page of its own, such as deleting a note. */
const AI_APP = /^ai_app(_|$)/;

/** Where a notification's address leads, or null when it leads nowhere. */
export function linkOf(data: unknown): AppLink | null {
    const { url, category } = (data ?? {}) as { url?: unknown; category?: unknown };
    if (typeof url !== "string" || !url) return null;
    // The Inbox has a line that says what happened.
    if (url === "/workspace" && AI_APP.test(String(category)))
        return { screen: "inbox", view: "updates" };
    return parseLink(url);
}

/** Somebody calls this person, or did: the open app has a card for that. */
export const isCall = (data: unknown): boolean =>
    (data as { category?: unknown } | null | undefined)?.category === "huddle_ring";

/** The team a notification says it is about. Not there from a server that does not say it yet. */
export const teamOf = (data: unknown): unknown =>
    (data as { team?: unknown } | null | undefined)?.team;

/** The app's path of what a link shows, as `usePathname` says it. */
function pathOf(link: AppLink): string {
    if (link.screen === "chat" && link.threadId && !link.commentId) {
        return `/chat/${link.id}/thread/${link.threadId}`;
    }
    return toRoute(link).split("?")[0]!;
}

/**
 * Whether the person is looking at what a notification is about: then it is not shown. A reminder
 * is shown all the same: it was asked for at this time.
 */
export function isOnScreen(data: unknown, path: string): boolean {
    const category = (data as { category?: unknown } | null | undefined)?.category;
    if (typeof category === "string" && category.endsWith("_reminder")) return false;
    const link = linkOf(data);
    // The path does not say which to-do is open.
    if (link?.screen === "todo") return false;
    return link !== null && "id" in link && pathOf(link) === path;
}

/**
 * What is on the screen, as the server names it (`presence.py`): it then files no activity, and
 * so pushes nothing, about a conversation that is being read. "" for every other screen.
 */
export function surfaceOf(path: string): string {
    const thread = /^\/chat\/[^/]+\/thread\/([^/]+)$/.exec(path)?.[1];
    if (thread) return `thread:${thread}`;
    const chat = /^\/chat\/([^/]+)$/.exec(path)?.[1];
    if (chat) return `channel:${chat}`;
    const task = /^\/task\/(\d+)(\/|$)/.exec(path)?.[1];
    return task ? `task:${task}` : "";
}
