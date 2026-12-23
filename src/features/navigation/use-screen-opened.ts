/**
 * Tells the simulator job which screen is in front. On focus, not on layout: a screen that is
 * on its way out can still be laid out after the next one, and would then be the one recorded.
 */
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { markScreenOpened } from "@/platform/simulator-check";

export function useScreenOpened(screen: string) {
    useFocusEffect(useCallback(() => markScreenOpened(screen), [screen]));
}
