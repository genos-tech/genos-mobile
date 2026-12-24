// The two servers of `scripts/test-transfer.sh`: the app's own, and another one it sends us to.
// The other one must never hear from us. At the end, /report tells what both saw.
import { createServer } from "node:http";

const seen = { own: [], other: 0 };
const other = createServer((_, answer) => {
    seen.other += 1;
    answer.end("from the other server");
}).listen(0, "127.0.0.1", () => {
    const elsewhere = `http://127.0.0.1:${other.address().port}/file`;
    const own = createServer((request, answer) => {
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
            seen.own.push({ url: request.url, authorization, cookie });
            if (request.url === "/file") {
                answer.setHeader("Set-Cookie", "a=b; Path=/");
                answer.setHeader("Cache-Control", "max-age=3600");
                return answer.end("x".repeat(300_000));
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
