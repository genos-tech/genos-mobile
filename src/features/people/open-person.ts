import { router } from "expo-router";

import { openScreen } from "@/features/links/open-address";

/** The page of a person. `name` is shown until, and unless, the team's list has a newer one. */
export const openPerson = (userId: string, name: string) =>
    openScreen({ screen: "person", id: userId, name });

/** The same from a sheet, which closes, so that "back" leads to the screen under it. */
export function openPersonUnder(userId: string, name: string): void {
    router.back();
    openPerson(userId, name);
}
