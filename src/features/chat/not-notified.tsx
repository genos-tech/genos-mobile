/**
 * After a message that names people who cannot read it: says so, and offers to add them. It is not
 * done by itself, since it changes who can see the chat.
 */
import { useEffect } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { working } from "@/features/working/working";
import { format } from "@shared/format";

export function NotNotified() {
    const words = useMessages().chat.notNotified;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    useEffect(
        () =>
            data?.whenNotNotified((report) => {
                const body = format(words.body, {
                    names: report.users.map((user) => user.name).join(", "),
                    scope: report.scopeName || words.thisChat,
                });
                if (!report.canAdd) return Alert.alert(words.title, body);
                Alert.alert(words.title, body, [
                    { text: words.notNow, style: "cancel" },
                    {
                        text: report.scope === "project" ? words.addToProject : words.add,
                        onPress: () => {
                            void working("adding", () => data.addMembers(report)).then(
                                (failed) => {
                                    if (failed.length) Alert.alert(words.failed);
                                }
                            );
                        },
                    },
                ]);
            }),
        [data, words]
    );
    return null;
}
