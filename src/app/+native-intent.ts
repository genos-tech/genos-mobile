import { parseLink } from "@shared/links";

import { toRoute } from "@/features/links/to-route";
import { isAppOpen, keepLink } from "@/features/links/waiting-link";
import { followed } from "@/features/teams/open-in-team";
import { session } from "@/features/session/session";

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
        const link = parseLink(path);
        const route = link ? toRoute(link) : "/";
        const { state } = session;
        if (isAppOpen(state)) return link && !initial && followed(link) ? null : route;
        if (link) keepLink(link, initial && state.status === "restoring");
        // While the app runs, a link must not disturb the sign-in, e.g. a code half typed.
        return initial ? route : null;
    } catch {
        return "/";
    }
}
