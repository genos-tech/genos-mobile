import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { log } from "@/platform/log";
import { connectedAiApps } from "@shared/ai-apps";

import { api } from "./session";
import { testAiApps } from "./test-session";

/**
 * The names of the connected AI apps, null while they are not known. Read again each time the
 * screen is back in front: the person may have just connected one.
 */
export function useAiApps(): string[] | null {
    const [names, setNames] = useState<string[] | null>(null);
    useFocusEffect(
        useCallback(() => {
            let current = true;
            const asked = api ? connectedAiApps(api) : testAiApps();
            asked?.then(
                (found) => {
                    if (current) setNames(found);
                },
                // What was read before stays: the row opens the page either way.
                (error: unknown) => log.error("account.ai_apps", { name: (error as Error).name })
            );
            return () => {
                current = false;
            };
        }, [])
    );
    return names;
}
