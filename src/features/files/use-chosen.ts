import { useSyncExternalStore } from "react";
import { Alert, Linking } from "react-native";

import type { MenuItem } from "@/components/menu";
import type { Data } from "@/features/data/data";
import { pickGif } from "@/features/gif/pick";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { type Original, pickFiles, pickPhotos, takePhoto } from "@/platform/pick";
import { format } from "@shared/format";
import { type Gif, gifAddress } from "@shared/gif";
import type { Attachment } from "@shared/messages";
import { MOST_FILES } from "@shared/outgoing";

import { addOriginals } from "./add-originals";

export interface ChosenFiles {
    files: Attachment[];
    /** How many are being made ready. */
    arriving: number;
    /** Where from. What is picked there is added. */
    choices: MenuItem[];
    /** Says why nothing can be added. Null while there is room. */
    full: (() => void) | null;
    /** Opens the GIF search and adds the one chosen there. */
    addGif: () => Promise<void>;
    /** Adds a GIF. */
    link: (gif: Gif) => Promise<void>;
    remove: (id: string) => void;
}

/** What is chosen for the field of a chat or a thread. */
export function useChosenFiles(data: Data, key: string): ChosenFiles {
    const t = useMessages();
    const { outgoing } = data;
    const files = useSyncExternalStore(outgoing.subscribe, () => outgoing.chosen(key));
    const arriving = useSyncExternalStore(outgoing.subscribe, () => outgoing.coming(key));

    const from = (pick: () => Promise<Original[] | null>) => () =>
        void pick()
            .then((originals) => {
                if (originals) return addOriginals(outgoing, key, originals);
                const { title, body, settings } = t.file.add.noCamera;
                Alert.alert(title, body, [
                    { text: t.chat.cancel, style: "cancel" },
                    { text: settings, onPress: () => void Linking.openSettings() },
                ]);
            })
            .catch((error: unknown) => {
                log.warn("file.pick_failed", { name: (error as Error).name });
                Alert.alert(t.file.add.notAdded.title, t.file.add.notAdded.body);
            });

    const link = async ({ title, url, preview, width, height }: Gif) => {
        const gif = { name: title || "GIF", url: gifAddress({ url, width, height }), preview };
        if (await outgoing.link(key, { ...gif, width, height })) return;
        Alert.alert(format(t.file.add.tooMany, { count: MOST_FILES }));
    };
    const addGif = async () => {
        const gif = await pickGif();
        if (gif) await link(gif);
    };

    const room = MOST_FILES - files.length - arriving;
    return {
        files,
        arriving,
        full:
            room > 0 ? null : () => Alert.alert(format(t.file.add.tooMany, { count: MOST_FILES })),
        choices: [
            {
                title: t.file.add.photos,
                icon: "photo.on.rectangle",
                run: from(() => pickPhotos(room)),
            },
            { title: t.file.add.camera, icon: "camera", run: from(takePhoto) },
            { title: t.file.add.files, icon: "folder", run: from(pickFiles) },
            { title: t.gif.title, icon: "play.rectangle", run: () => void addGif() },
        ],
        addGif,
        link,
        remove: (id) => void outgoing.remove(key, id),
    };
}
