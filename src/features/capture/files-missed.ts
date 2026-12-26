import { Alert } from "react-native";

import { getMessages } from "@/i18n";
import type { Captured } from "@shared/capture";
import { titleOf } from "@shared/capture-server";
import { format } from "@shared/format";

/** The task was saved a while ago, and not all of its files could be added to it. */
export function tellFilesMissed(item: Captured, missed: number): void {
    const t = getMessages().tasks;
    Alert.alert(
        t.notChanged.title,
        format(t.filesMissed, {
            count: missed,
            total: item.files?.length ?? missed,
            title: titleOf(item.text),
        })
    );
}
