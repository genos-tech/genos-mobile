import { Alert } from "react-native";

import { getMessages } from "@/i18n";
import { log } from "@/platform/log";
import { discard, type Original, prepare } from "@/platform/pick";
import { format } from "@shared/format";
import { MOST_FILES, type Outgoing, type Picked } from "@shared/outgoing";

/**
 * Makes what was picked or shared ready and adds it to what is chosen under `key`. Says what could
 * not be added. `missed`: so many were lost before they got here.
 */
export async function addOriginals(
    outgoing: Outgoing,
    key: string,
    originals: Original[],
    missed = 0
): Promise<void> {
    if (!originals.length && !missed) return;
    const oneDone = outgoing.expect(key, originals.length);
    const large: string[] = [];
    let [failed, tooMany, most] = [missed > 0, false, 0];
    // One after the other: a photo needs much memory while it is written anew.
    for (const original of originals) {
        let picked: Picked | undefined;
        try {
            picked = await prepare(original);
            const { tooLarge, tooMany: full, limit } = await outgoing.add(key, [picked]);
            large.push(...tooLarge);
            tooMany ||= full;
            most = limit;
        } catch (error) {
            log.warn("file.add_failed", { name: (error as Error).name });
            failed = true;
        }
        // What was added has moved away.
        discard(original.uri);
        if (picked) discard(picked.uri);
        oneDone();
    }
    const { tooLarge, tooMany: full, notAdded } = getMessages().file.add;
    if (large.length) {
        const names = large.join(", ");
        Alert.alert(tooLarge.title, format(tooLarge.body, { names, limit: most }));
    } else if (tooMany) Alert.alert(format(full, { count: MOST_FILES }));
    else if (failed) Alert.alert(notAdded.title, notAdded.body);
}
