/**
 * The AI apps that get their own mark. The list is the web app's: only these two exact names, which
 * the server itself gives. Anything else is some app, with no mark.
 */
export type ViaApp = "claude" | "chatgpt";

export const VIA_APP_NAMES: Record<ViaApp, string> = { claude: "Claude", chatgpt: "ChatGPT" };

export const appFamily = (value: unknown): ViaApp | undefined =>
    value === "claude" || value === "chatgpt" ? value : undefined;

/** The app a message, a comment or a change was written through, from its `via`. */
export function viaApp(via: unknown): ViaApp | undefined {
    const { kind, app } = (via ?? {}) as { kind?: unknown; app?: unknown };
    return kind === "oauth" || kind === "api_key" ? appFamily(app) : undefined;
}

/** The same, from the `metadata` of a message or of an inbox entry. */
export const writtenBy = (metadata: unknown): ViaApp | undefined =>
    viaApp((metadata as { via?: unknown } | null | undefined)?.via);
