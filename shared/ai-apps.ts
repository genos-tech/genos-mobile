/** The AI apps (Claude, ChatGPT…) the person connected to Genos: the web's Settings, "AI apps". */
import type { Api } from "./api";

/** Their names, each once, in the server's order. */
export async function connectedAiApps(api: Api): Promise<string[]> {
    const answer = await api.get<{ connections?: { client?: { name?: unknown } }[] }>(
        "/api/v2/mcp/connections/"
    );
    const names = (Array.isArray(answer?.connections) ? answer.connections : []).map((one) => {
        const name = one?.client?.name;
        return typeof name === "string" ? name.trim() : "";
    });
    return [...new Set(names)].filter(Boolean);
}
