import type { Messages } from "@/i18n";
import { choose } from "@/platform/choose";
import type { AskState } from "@shared/ask";

/** Goes to another conversation. That ends an answer that still arrives, so it asks before. */
export function leave({ turns }: AskState, messages: Messages, go: () => void): void {
    if (turns.at(-1)?.state !== "running") return go();
    const { title, stop } = messages.ask.leave;
    choose(title, [{ title: stop, destructive: true, run: go }], messages.chat.cancel);
}
