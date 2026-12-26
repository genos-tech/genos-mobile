import { parseLink } from "@shared/links";

import { arrived } from "@/features/links/arrival";
import { toRoute } from "@/features/links/to-route";
import { isAppOpen, keepLink } from "@/features/links/waiting-link";
import { session } from "@/features/session/session";

/** The app's own address with nothing after it: it was started from its icon. */
const PLAIN = /^(genos(-dev)?:\/*|\/?)$/i;

/**
 * Every link from outside passes here first. An unknown one opens the home screen. While the app is
 * not open for anyone, the link is kept for after the sign-in.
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
        const link = parseLink(path);
        const route = link ? toRoute(link) : "/";
        const { state } = session;
        if (isAppOpen(state)) return route;
        if (link) keepLink(link, initial && state.status === "restoring");
        // While the app runs, a link must not disturb the sign-in, e.g. a code half typed.
        return initial ? route : null;
    } catch {
        return "/";
    }
}
