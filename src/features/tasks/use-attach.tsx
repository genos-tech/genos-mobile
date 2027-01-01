/** Putting links and files on a task, and taking them off. */
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Alert, Linking } from "react-native";

import type { MenuItem } from "@/components/menu";
import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import {
    discard,
    keepPicked,
    type Original,
    pickFiles,
    pickPhotos,
    prepare,
    takePhoto,
} from "@/platform/pick";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import { noRoomOf } from "@shared/no-room";
import type { TaskPage, TaskServer } from "@shared/task-server";

import { attachToTask } from "./attach";
import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

/** As many photos at once as a message takes. */
const MOST_AT_ONCE = 10;

export function useAttach(task: TaskPage["task"]) {
    const t = useMessages();
    const tasks = useTasks();
    const [busy, setBusy] = useState(false);
    const { id, title } = task;

    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    /** What is said of a file that did not get there. */
    const reason = (error: unknown) => {
        const room = noRoomOf(error);
        return room ? t.file.noRoom[room] : t.tasks.notChanged[whyNot(error)];
    };
    const run = (work: (server: TaskServer) => Promise<void>) =>
        working("removing", async () => tasks?.relate(id, work)).catch((error: unknown) =>
            say(whyNot(error))
        );
    const canAdd = () => {
        const online = !!tasks && !tasks.isOffline();
        if (!online) say("offline");
        return online;
    };

    /**
     * Not in the store of this team: it goes on when the screen or the team is left, and says what
     * did not arrive.
     */
    const addFiles = async (originals: Original[]) => {
        if (!originals.length) return;
        setBusy(true);
        const done = keepPicked();
        let missed = 0;
        let why = t.tasks.notChanged.failed as string;
        // One after the other: a photo needs much memory while it is written anew.
        for (const original of originals) {
            try {
                const picked = await prepare(original);
                try {
                    await attachToTask(id, picked, Crypto.randomUUID());
                } finally {
                    discard(picked.uri);
                }
            } catch (error) {
                missed += 1;
                why = reason(error);
            } finally {
                discard(original.uri);
            }
        }
        done();
        setBusy(false);
        void tasks?.refresh(`task:${id}`).catch(() => {});
        if (!missed) return haptics.success();
        const count = format(t.tasks.filesMissed, {
            count: missed,
            total: originals.length,
            title,
        });
        Alert.alert(t.tasks.notChanged.title, `${count} ${why}`);
    };
    const from = (pick: () => Promise<Original[] | null>) => () => {
        if (busy || !canAdd()) return;
        void pick()
            .then((originals) => {
                if (originals) return addFiles(originals);
                const { title, body, settings } = t.file.add.noCamera;
                Alert.alert(title, body, [
                    { text: t.chat.cancel, style: "cancel" },
                    { text: settings, onPress: () => void Linking.openSettings() },
                ]);
            })
            .catch(() => say("failed"));
    };
    const remove = (title: string, work: (server: TaskServer) => Promise<void>) =>
        choose(
            title,
            [{ title: t.tasks.remove, destructive: true, run: () => void run(work) }],
            t.chat.cancel
        );
    const removeItem = (name: string, run: () => void): MenuItem => ({
        title: format(t.tasks.removeNamed, { title: name }),
        icon: "xmark",
        destructive: true,
        run,
    });

    return {
        busy,
        canAdd,
        sources: [
            {
                title: t.file.add.photos,
                icon: "photo.on.rectangle",
                run: from(() => pickPhotos(MOST_AT_ONCE)),
            },
            { title: t.file.add.camera, icon: "camera", run: from(takePhoto) },
            { title: t.file.add.files, icon: "folder", run: from(pickFiles) },
        ] satisfies MenuItem[],
        /** Rejects when it was not added: what was typed stays. */
        async addLink(typed: string) {
            const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
            if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) {
                Alert.alert(t.tasks.notALink);
                throw new Error("not a link");
            }
            try {
                await tasks?.relate(id, (server) => server.addLink(id, url));
                haptics.success();
            } catch (error) {
                say(whyNot(error));
                throw error;
            }
        },
        linkItems: (url: string, name: string): MenuItem[] => [
            removeItem(name, () =>
                remove(format(t.tasks.removeNamed, { title: name }), (server) =>
                    server.removeLink(id, url)
                )
            ),
        ],
        fileItems: (fileId: number, name: string): MenuItem[] => [
            removeItem(name, () =>
                remove(format(t.tasks.removeNamed, { title: name }), (server) =>
                    server.removeFile(id, fileId)
                )
            ),
        ],
    };
}
