/** A text as a file, handed to the system's share sheet: to Files, Mail or another app. */
import { Share } from "react-native";
import { File } from "expo-file-system";

import { discard, newPlace } from "./pick";

export async function shareTextFile(name: string, text: string): Promise<void> {
    const place = newPlace();
    place.create({ intermediates: true });
    const file = new File(place, name);
    try {
        file.create();
        // Whole before the sheet opens on it.
        file.writeSync(text);
        await Share.share({ url: file.uri });
    } finally {
        discard(file.uri);
    }
}
