// The two servers of `scripts/test-transfer.sh`: the app's own, and another one it sends us to.
// The other one must never hear from us. At the end, /report tells what both saw.
import { Buffer } from "node:buffer";
import { createServer } from "node:http";

const seen = { own: [], other: 0, uploads: [] };
const other = createServer((_, answer) => {
    seen.other += 1;
    answer.end("from the other server");
}).listen(0, "127.0.0.1", () => {
    const elsewhere = `http://127.0.0.1:${other.address().port}/file`;
    const own = createServer((request, answer) => {
        if (request.url === "/early") {
            // Says no before it has read everything, and hangs up.
            answer.writeHead(404, { Connection: "close" });
            answer.end('{"error":"no"}');
            return setTimeout(() => request.socket.destroy(), 100);
        }
        const chunks = [];
        request.on("data", (chunk) => chunks.push(chunk));
        request.on("end", () => {
            if (request.url === "/report") {
                // Not before all of it has arrived there.
                return answer.end(JSON.stringify(seen), () =>
                    setTimeout(() => process.exit(0), 500)
                );
            }
            const { authorization, cookie } = request.headers;
            const port = request.socket.remotePort;
            seen.own.push({ url: request.url, authorization, cookie, port });
            if (request.url === "/file") {
                answer.setHeader("Set-Cookie", "a=b; Path=/");
                answer.setHeader("Cache-Control", "max-age=3600");
                return answer.end("x".repeat(300_000));
            }
            if (request.url === "/file?w=800") {
                answer.setHeader("X-Media-Variant", "w800");
                return answer.end("a smaller one");
            }
            if (request.url === "/words") {
                // Like genos-api: with nothing about a cache.
                answer.setHeader("Content-Type", "application/json");
                return answer.end('{"text":"words of a chat"}');
            }
            if (request.url === "/words-to-keep") {
                answer.setHeader("Cache-Control", "public, max-age=3600");
                return answer.end('{"text":"words of a chat"}');
            }
            if (request.url.startsWith("/redirect/")) {
                answer.writeHead(Number(request.url.split("/")[2]), { Location: elsewhere });
                return answer.end("moved");
            }
            if (request.url === "/endless") {
                const more = setInterval(() => answer.write("x".repeat(50_000)), 5);
                return request.socket.on("close", () => clearInterval(more));
            }
            if (request.url === "/broken") {
                answer.writeHead(200, { "Content-Length": "1000" });
                answer.write("half");
                return setTimeout(() => request.socket.destroy(), 50);
            }
            if (request.url.startsWith("/upload")) {
                seen.uploads.push({
                    type: request.headers["content-type"],
                    size: Number(request.headers["content-length"]),
                    body: Buffer.concat(chunks).toString("latin1").slice(0, 400),
                    received: Buffer.concat(chunks).length,
                });
                answer.writeHead(request.url === "/upload" ? 201 : 413);
                return answer.end('{"said":"yes"}');
            }
            if (request.url === "/slow") return;
            if (request.url === "/slow-end") {
                answer.writeHead(200, { "Content-Length": "1000" });
                return answer.write("half");
            }
            answer.writeHead(404);
            answer.end("not here");
        });
    }).listen(0, "127.0.0.1", () => console.log(own.address().port));
});
