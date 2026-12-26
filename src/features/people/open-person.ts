import { openScreen } from "@/features/links/open-address";

/** The page of a person. `name` is shown until, and unless, the team's list has a newer one. */
export const openPerson = (userId: string, name: string) =>
    openScreen({ screen: "person", id: userId, name });
