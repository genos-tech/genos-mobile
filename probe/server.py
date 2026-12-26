"""The probe's site: two pages and a worker, under the content policy genosai.dev sends."""

import base64
import hashlib
import http.server
import sys

IMPORT_MAP = '{"imports":{"/assets/entry-mapped.js":"/assets/code-d41d8cd9.js"}}'
HASH = base64.b64encode(hashlib.sha256(IMPORT_MAP.encode()).digest()).decode()
# What matters of the site's policy: scripts from the own address only, plus the import map by hash.
POLICY = (
    "default-src 'self'; script-src 'self' 'sha256-%s'; worker-src 'self' blob:; "
    "connect-src 'self'; object-src 'none'; base-uri 'self'" % HASH
)
PAGE = (
    '<!doctype html><meta charset="utf-8"><script type="importmap">%s</script>'
    '<script src="/page.js"></script>' % IMPORT_MAP
)

PAGE_JS = """
const say = (step, more = {}) =>
    window.webkit?.messageHandlers?.probe?.postMessage(JSON.stringify({ step, ...more }));
const fail = (step) => (error) => say(step, { error: String(error).slice(0, 200) });
const has = () => ({ sw: "serviceWorker" in navigator, caches: typeof caches !== "undefined" });

window.take = async (b64, sha) => {
    const t0 = performance.now();
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (hex !== sha) return say("refused", { why: "hash" });
    const t1 = performance.now();
    const cache = await caches.open("code");
    await cache.put(
        "/assets/code-d41d8cd9.js",
        new Response(bytes, { headers: { "Content-Type": "text/javascript" } })
    );
    const t2 = performance.now();
    const module = await import("/assets/entry-mapped.js");
    say("ran", {
        length: module.default,
        decodeAndHashMs: Math.round(t1 - t0),
        putMs: Math.round(t2 - t1),
        importMs: Math.round(performance.now() - t2),
    });
};

(async () => {
    say("loaded", has());
    if (!("serviceWorker" in navigator)) return say("end");
    const before = {
        registrations: (await navigator.serviceWorker.getRegistrations()).length,
        caches: (await caches.keys()).length,
    };
    say("before", before);
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
        await new Promise((ok) =>
            navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true })
        );
    }
    say("controlled");
})().catch(fail("failed"));
"""

WORKER_JS = """
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
    if (!new URL(event.request.url).pathname.startsWith("/assets/")) return;
    event.respondWith(
        caches
            .open("code")
            .then((cache) => cache.match(event.request))
            .then((kept) => kept || fetch(event.request))
    );
});
"""


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        pages = {
            "/": (PAGE, "text/html"),
            "/page.js": (PAGE_JS, "text/javascript"),
            "/sw.js": (WORKER_JS, "text/javascript"),
        }
        # No /assets/ file is here: one that runs can only have come from the worker's cache.
        body, kind = pages.get(path, ("not here", "text/plain"))
        self.send_response(200 if path in pages else 404)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Security-Policy", POLICY)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body.encode())
        sys.stderr.write("SERVED %s %s\n" % (path, 200 if path in pages else 404))

    def log_message(self, *args):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
