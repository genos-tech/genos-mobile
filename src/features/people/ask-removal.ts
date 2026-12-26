import { Alert } from "react-native";

import type { Messages } from "@/i18n";
import { format } from "@shared/format";
import type { OpenWork } from "@shared/team-admin";

/** Asks before somebody is taken out of a team or a project, and what becomes of their open work. */
export function askRemoval(
    t: Messages,
    title: string,
    body: string,
    work: OpenWork,
    remove: (unassign: boolean) => void
): void {
    const words = t.team.remove;
    const some = work.tasks + work.milestones > 0;
    Alert.alert(
        title,
        [body, some && format(words.work, { ...work })].filter(Boolean).join("\n\n"),
        [
            ...(some
                ? [
                      {
                          text: words.unassign,
                          style: "destructive" as const,
                          onPress: () => remove(true),
                      },
                  ]
                : []),
            {
                text: some ? words.keepWork : words.remove,
                style: "destructive",
                onPress: () => remove(false),
            },
            { text: t.chat.cancel, style: "cancel" },
        ]
    );
}
