/** "Ask Genos" from a message, a thread or a task. It opens the screen, and nothing is sent. */
import { router } from "expo-router";

import type { Messages } from "@/i18n";
import type { Ask } from "@shared/ask";
import type { AskAbout, AskRef } from "@shared/ask-refs";

import { leave } from "./leave";

const open = () => router.push("/ask");

/** The conversation about a task or a thread. One that is there already stays as it is. */
export function askAbout(ask: Ask, messages: Messages, about: AskAbout): void {
    const now = ask.get().about;
    if (now && JSON.stringify(now) === JSON.stringify(about)) return open();
    leave(ask.get(), messages, () => {
        void ask.about(about);
        open();
    });
}

/** A new conversation with one thing named in the field. */
export function askNaming(ask: Ask, messages: Messages, ref: AskRef): void {
    leave(ask.get(), messages, () => {
        ask.askAbout(ref);
        open();
    });
}
