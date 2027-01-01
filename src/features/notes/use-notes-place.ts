/** The section and folder of the Notes tab that are kept, and brought back when the app starts. */
import { useFocusEffect, useNavigation } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { choices } from "@/features/choices/choices";
import { arrivedSince } from "@/features/links/arrival";
import { tapWaits } from "@/platform/push";
import type { Section } from "@shared/notes";

/**
 * For the first screen of the tab. It opens what was open over itself before the tab is looked at,
 * and keeps "nothing open" whenever it is in front again.
 */
export function useNotesStart(): void {
    const navigation = useNavigation();
    const [kept] = useState(() => choices.get().notes);
    const waiting = useRef(kept !== null);
    useFocusEffect(
        useCallback(() => {
            if (!waiting.current) choices.set({ notes: null });
        }, [])
    );
    useEffect(() => {
        if (!waiting.current || !kept) return;
        waiting.current = false;
        // A link to this screen itself wins, and one to a note or folder of the tab has it open.
        const asked = navigation.isFocused() && (arrivedSince(0) || tapWaits());
        if (asked) choices.set({ notes: null });
        if (asked || (navigation.getState()?.routes.length ?? 0) > 1) return;
        const { section, folder, ...group } = kept;
        navigation.dispatch(
            StackActions.push("notes/[section]", {
                section,
                ...paramsOf({ folder: folder ?? undefined, ...group }),
                kept: "1",
            })
        );
    }, [kept, navigation]);
}

/** What of a section a screen shows: a folder, or a project, a milestone or a chat. */
export type Within = Partial<Record<"folder" | "project" | "milestone", number>> & {
    chat?: string;
};

/** As a route takes them. */
export const paramsOf = (within: Within): Record<string, string> =>
    Object.fromEntries(
        Object.entries(within).flatMap(([name, value]) =>
            value === undefined ? [] : [[name, String(value)]]
        )
    );

/** For a section or a part of it. `gone`: it is not there any more. */
export function useNotesPlace(
    section: Section,
    { folder, project, milestone, chat }: Within,
    gone: boolean,
    /** It was opened because it was kept: with the folder gone, it goes without a word. */
    brought: boolean
): void {
    const navigation = useNavigation();
    useFocusEffect(
        useCallback(() => {
            if (gone) return;
            const notes = { section, folder: folder ?? null, project, milestone, chat };
            choices.set({ notes });
        }, [section, folder, project, milestone, chat, gone])
    );
    useEffect(() => {
        if (brought && gone) navigation.goBack();
    }, [brought, gone, navigation]);
}
