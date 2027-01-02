import { random } from "@/platform/browser";
import { ApiError } from "@shared/api";
import type { TeamDoor } from "@shared/team-door";

/**
 * "Start on my own": the id of the person's own team, or null when none could be made. The server
 * makes a first workspace by itself only for who never had a team and was never invited to one;
 * for the others the app creates it, with the example content a new person gets.
 */
export async function startOwnTeam(
    door: TeamDoor,
    name: string,
    /** A team the person is in by now: an earlier press whose answer was lost made it. */
    mine: () => Promise<string | null>
): Promise<string | null> {
    const started = await door.start(name).catch((error: unknown) => {
        // Without a connection nothing else would work either. Any other trouble of that one
        // route must not leave the person without a way on.
        if (error instanceof ApiError && error.kind === "offline") throw error;
        return null;
    });
    if (started?.kind === "created") return started.teamId;
    const there = await mine();
    if (there) return there;
    // A team's name is taken once in all of Genos.
    return (
        (await door.create(name, true)) ?? (await door.create(`${name} ${random.hex(2)}`, true))
    );
}
