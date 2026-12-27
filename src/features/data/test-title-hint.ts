/**
 * A task that is nearly the same as the one being written, for the pictures of the simulator check
 * and for its tests. Like the invented chats, it is never part of a release:
 * `scripts/check-bundle.mjs` proves it. Nothing here unless the check asked for it by name.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import type { Api } from "@shared/api";

/** Null unless the check asks for it: then the server says that it has the switch on. */
export function testTitleHintApi(): Api | null {
    if (Settings.get("genosTestCapture") !== "similar") return null;
    const japanese = getLocales()[0]?.languageCode === "ja";
    const task = {
        taskId: "test-task-214",
        displayId: "KSK-214",
        title: japanese ? "開館時間の文字が途中で切れる" : "Opening hours text is cut off",
        status: "WIP",
        isMilestone: false,
    };
    return {
        get: async () => ({ task_title_hint: true }),
        post: async () => ({ task }),
    } as unknown as Api;
}
