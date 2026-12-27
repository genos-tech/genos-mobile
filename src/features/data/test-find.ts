/**
 * What was opened lately and starred, for the pictures of the search. Invented, as the rest of the
 * test session, and never part of a release.
 */
import { Settings } from "react-native";

import type { Found } from "@shared/find";
import type { RecentItem, RecentStore } from "@shared/recent";

export async function fillWithTestFind(store: Pick<RecentStore, "setMark">): Promise<void> {
    const recent: RecentItem[] = [
        { kind: "task", id: "test-task-214" },
        { kind: "chat", id: "test-chat-2" },
        { kind: "note", id: "test-note-1", noteKind: "personal" },
        { kind: "chat", id: "test-chat-1" },
        { kind: "note", id: "test-note-8", noteKind: "task" },
    ];
    // Their names come from what the test session has on the device.
    const favorites: Found[] = [
        { kind: "project", id: "1", title: "" },
        { kind: "note", id: "test-note-2", noteKind: "personal", title: "", place: "" },
    ];
    if (Settings.get("genosTestStar") === "milestone") {
        favorites.push({
            kind: "task",
            id: "test-task-180",
            displayId: "",
            title: "",
            status: null,
            milestone: true,
            project: "",
        });
    }
    // More than the Notes tab shows at once, for the pictures of "Show all".
    if (Settings.get("genosTestStar") === "many") {
        for (const id of [1, 3, 6, 7, 8, 9]) {
            const noteKind = id === 8 ? "task" : id === 9 ? "chat" : "personal";
            favorites.push({
                kind: "note",
                id: `test-note-${id}`,
                noteKind,
                title: "",
                place: "",
            });
        }
    }
    await store.setMark("recent", JSON.stringify(recent));
    await store.setMark("favorites", JSON.stringify(favorites));
}
