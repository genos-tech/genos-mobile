/**
 * The page of the human check at password sign-in: Cloudflare Turnstile, which only runs in a web
 * page. It holds the check and nothing else. What the person types never gets there.
 */
import { GENOS_WEB_HOST } from "./links";

/** The check works on the site's own address only, so the page is opened as if it were there. */
export const HUMAN_CHECK_URL = `https://${GENOS_WEB_HOST}/`;
const PROVIDER = "https://challenges.cloudflare.com";

export type HumanCheckMessage =
    | { type: "token"; token: string }
    /** The token was not used in time. The check runs again by itself. */
    | { type: "expired" }
    | { type: "failed" };

const LONGEST_TOKEN = 2048;

/** The site key is public. Anything that does not look like one gives no check. */
export const readSiteKey = (value: unknown): string | null =>
    typeof value === "string" && /^[0-9A-Za-z_-]{10,64}$/.test(value) ? value : null;

export interface HumanCheckLook {
    dark: boolean;
    /** The narrow form, for less than 300 points of width. */
    compact: boolean;
    language: string;
}

export function humanCheckPage(siteKey: string, look: HumanCheckLook): string {
    const options = JSON.stringify({
        sitekey: siteKey,
        theme: look.dark ? "dark" : "light",
        size: look.compact ? "compact" : "flexible",
        language: look.language,
    });
    return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${PROVIDER}; frame-src ${PROVIDER}; connect-src ${PROVIDER}; style-src 'unsafe-inline'">
<style>html,body{margin:0;background:transparent}#check{display:flex;justify-content:center}#check>*{flex:1 1 auto;text-align:center}</style>
</head><body><div id="check"></div><script>
(function () {
    var id;
    function tell(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
    function fail() { tell({ type: "failed" }); }
    window.genosCheckReady = function () {
        var options = ${options};
        options.callback = function (token) { tell({ type: "token", token: token }); };
        options["expired-callback"] = function () { tell({ type: "expired" }); };
        options["error-callback"] = fail;
        id = window.turnstile.render("#check", options);
    };
    window.genosCheckAgain = function () { if (id !== undefined) window.turnstile.reset(id); };
    var script = document.createElement("script");
    script.src = "${PROVIDER}/turnstile/v0/api.js?render=explicit&onload=genosCheckReady";
    script.onerror = fail;
    document.head.appendChild(script);
})();
</script></body></html>`;
}

/** Whether the check's view may load this address: its own page, and the provider's frames. */
export function isHumanCheckAddress(url: string, topFrame: boolean): boolean {
    if (topFrame) return url === HUMAN_CHECK_URL || `${url}/` === HUMAN_CHECK_URL;
    return url === "about:blank" || url === "about:srcdoc" || url.startsWith(`${PROVIDER}/`);
}

export function parseHumanCheck(data: unknown): HumanCheckMessage | null {
    if (typeof data !== "string" || data.length > LONGEST_TOKEN + 100) return null;
    let value: { type?: unknown; token?: unknown } | null;
    try {
        value = JSON.parse(data);
    } catch {
        return null;
    }
    if (value?.type === "expired" || value?.type === "failed") return { type: value.type };
    return value?.type === "token" &&
        typeof value.token === "string" &&
        value.token &&
        value.token.length <= LONGEST_TOKEN
        ? { type: "token", token: value.token }
        : null;
}
