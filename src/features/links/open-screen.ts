import { router } from "expo-router";

import { holdInvitation } from "@/features/teams/invitation";
import type { AppLink } from "@shared/links";

import { toRoute } from "./to-route";

export function openScreen(link: AppLink): void {
    if (link.screen === "invitation") holdInvitation(link.token);
    // A tab is switched to; everything else opens on top, so "back" returns here.
    if ("id" in link) router.push(toRoute(link));
    else router.navigate(toRoute(link));
}
