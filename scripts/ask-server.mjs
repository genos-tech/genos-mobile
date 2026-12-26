// A small stand-in for the server that answers questions, for the simulator check: half of the
// answer comes at once, the rest after a silence. It writes its port, and then what happened, one
// line each. No model is asked.
// Usage: node ask-server.mjs <port, or 0 for any> <seconds of silence>
import { createServer } from "node:http";

const [port, silence] = process.argv.slice(2).map(Number);

const server = createServer((request, response) => {
    const say = (event) => response.write(`${JSON.stringify(event)}\n`);
    console.log(`asked ${request.method} ${request.url}`);
    request.resume();
    response.writeHead(200, { "Content-Type": "application/x-ndjson", "X-Genos-Session": "live" });
    say({ type: "answer_delta", text: "The first half of the answer is here. 🎟️ " });
    const timer = setTimeout(() => {
        say({ type: "answer_delta", text: "And this is the second half." });
        say({ type: "done", session_id: "live" });
        response.end();
        console.log("answered");
    }, silence * 1000);
    response.on("close", () => {
        if (response.writableEnded) return;
        clearTimeout(timer);
        console.log("closed by the app");
    });
});
server.listen(port, "127.0.0.1", () => console.log(server.address().port));
