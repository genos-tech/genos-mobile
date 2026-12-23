/** What a tapped address in a message may open. */
import { type AppLink, parseLink } from "./links";

/**
 * A screen of the app, a web page or an e-mail address; null for everything else. A message can
 * hold any address, so only these schemes are passed on to the system. A name and a password in an
 * address are refused too: they exist to make one site look like another.
 */
export function openable(href: string): { app: AppLink } | { url: string } | null {
    const url = href.trim();
    // Control characters are dropped by whoever opens it, so what was checked would not be opened.
    // eslint-disable-next-line no-control-regex
    if (!url || /[\u0000-\u0020\u007f\\]/.test(url)) return null;
    const app = /^https:/i.test(url) ? parseLink(url) : null;
    if (app) return { app };
    if (/^https?:\/\/[^/?#@]+([/?#]|$)/i.test(url)) return { url };
    // No fields after the address: those can fill in a message for the person.
    return /^mailto:[^?@]+@[^?@]+$/i.test(url) ? { url } : null;
}
