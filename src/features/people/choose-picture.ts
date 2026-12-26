/** One square picture for a person or a group, from the photos or the camera. */
import { Alert, Linking } from "react-native";

import type { MenuItem } from "@/components/menu";
import { type Messages, useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { pickSquare, prepareSquare } from "@/platform/pick";
import type { Picked } from "@shared/outgoing";

async function choose(from: "photos" | "camera", t: Messages): Promise<Picked | null> {
    try {
        const originals = await pickSquare(from);
        if (originals) return originals[0] ? await prepareSquare(originals[0]) : null;
        const { title, body, settings } = t.file.add.noCamera;
        Alert.alert(title, body, [
            { text: t.chat.cancel, style: "cancel" },
            { text: settings, onPress: () => void Linking.openSettings() },
        ]);
    } catch (error) {
        log.warn("picture.pick_failed", { name: (error as Error).name });
        Alert.alert(t.editProfile.noPicture.title, t.editProfile.noPicture.body);
    }
    return null;
}

/** The two places a picture can come from, for a menu. */
export function usePictureChoices(onPicture: (picture: Picked) => void): MenuItem[] {
    const t = useMessages();
    const from = (place: "photos" | "camera") => () =>
        void choose(place, t).then((picture) => {
            if (picture) onPicture(picture);
        });
    return [
        { title: t.editProfile.photos, icon: "photo.on.rectangle", run: from("photos") },
        { title: t.editProfile.camera, icon: "camera", run: from("camera") },
    ];
}
