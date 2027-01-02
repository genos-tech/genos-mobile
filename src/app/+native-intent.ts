import { parseLink } from "@shared/links";

import { arrived } from "@/features/links/arrival";
import { toRoute } from "@/features/links/to-route";
import { isAppOpen, keepLink } from "@/features/links/waiting-link";
import { followed } from "@/features/teams/open-in-team";
import { session } from "@/features/session/session";

/** The app's own address with nothing after it: it was started from its icon. */
const PLAIN = /^(genos(-dev)?:\/*|\/?)$/i;

/** The share extension brings the app up with it. What was shared opens its own sheet. */
const SHARE = /^genos(-dev)?:\/\/share\/?$/i;

/**
 * Every link from outside passes here first. An unknown one opens the home screen. While the app is
 * not open for anyone, the link is kept for after the sign-in. One of another team of this person
 * opens in that team.
 */
export function redirectSystemPath({
    path,
    initial,
}: {
    path: string;
    initial: boolean;
}): string | null {
    try {
        if (!initial || !PLAIN.test(path)) arrived();
        if (SHARE.test(path)) return initial ? "/" : null;
        const link = parseLink(path);
        let route = link ? toRoute(link) : "/";
        // The app opens at a project's page under one of four tabs that all have it. Its own is
        // Tasks. A link that arrives while the app runs stays in the tab the person is in.
        if (initial && link?.screen === "project") route = `/(tabs)/(tasks)${route}`;
        const { state } = session;
        if (isAppOpen(state)) return link && !initial && followed(link) ? null : route;
        if (link) keepLink(link, initial && state.status === "restoring");
        // While the app runs, a link must not disturb the sign-in, e.g. a code half typed.
        return initial ? route : null;
    } catch {
        return "/";
    }
}
