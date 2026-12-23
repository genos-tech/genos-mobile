import { parseLink } from "@shared/links";

import { toRoute } from "@/features/links/to-route";

/** Every link from outside passes here first. An unknown one opens the home screen. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
    try {
        const link = parseLink(path);
        return link ? toRoute(link) : "/";
    } catch {
        return "/";
    }
}
