# Probe only: pages for the frames test, and what was asked for, by host name.
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

FRAMES = [
    ("same-host", "http://listed.test:8765", ""),
    ("subdomain", "http://sub.listed.test:8765", ""),
    ("subdomain-sandboxed", "http://sub.listed.test:8765", "sandbox='allow-scripts'"),
    ("other-site", "http://other.test:8765", ""),
    ("other-site-sandboxed", "http://other.test:8765", "sandbox='allow-scripts'"),
]


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        query = {key: value[0] for key, value in parse_qs(url.query).items()}
        view, name = query.get("view", "?"), query.get("name", "?")
        if url.path != "/favicon.ico":
            print(f"SEEN view={view} {url.path[1:] or 'main'} {name} host={self.headers['Host']}", flush=True)
        if url.path == "/":
            frames = "".join(
                f"<iframe {extra} src='{origin}/frame?view={view}&name={frame}'></iframe>"
                for frame, origin, extra in FRAMES
            )
            body = f"""<!doctype html>{frames}
<iframe srcdoc="<img src='http://listed.test:8765/frame-ran?view={view}&name=srcdoc'>"></iframe>
<script>
window.webkit?.messageHandlers?.probe?.postMessage('main-page-spoke');
setTimeout(() => {{ location.href = 'http://other.test:8765/left?view={view}&name=main-frame-to-other-site'; }}, 8000);
</script>"""
        elif url.path == "/frame":
            body = f"<!doctype html><script>new Image().src='/frame-ran?view={view}&name={name}';</script>"
        else:
            body = "<!doctype html>ok"
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
