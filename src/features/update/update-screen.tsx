import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { Notice } from "@/components/notice";
import { useMessages } from "@/i18n";
import { openStore, storePage } from "@/platform/store-page";
import { markScreenOpened } from "@/platform/simulator-check";
import { spacing } from "@/theme";

import { update } from "./update";

/** In place of the whole app while the server says that this version is too old. */
export function UpdateScreen() {
    const t = useMessages();
    const [checking, setChecking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const say = (action: () => Promise<string | null>) => {
        setProblem(null);
        void action().then(setProblem);
    };
    const checkAgain = () => {
        setChecking(true);
        say(async () => {
            const answered = await update.check();
            setChecking(false);
            // Taken again: the app is back in place of this screen.
            return answered ? t.update.stillOld : t.update.noAnswer;
        });
    };
    const getUpdate = () =>
        say(() =>
            openStore().then(
                () => null,
                () => t.update.noStore
            )
        );

    return (
        <MessageView
            icon="arrow.down.app"
            title={t.update.title}
            body={t.update.body}
            onLayout={() => markScreenOpened("update")}
        >
            <View style={{ alignItems: "center", gap: spacing.sm, paddingTop: spacing.md }}>
                {storePage ? (
                    <Button
                        variant="primary"
                        title={t.update.get}
                        accessibilityRole="link"
                        accessibilityHint={t.update.opensStore}
                        onPress={getUpdate}
                    />
                ) : null}
                <Button
                    variant={storePage ? "link" : "primary"}
                    title={t.update.checkAgain}
                    busy={checking}
                    onPress={checkAgain}
                />
                {problem ? <Notice kind="info" text={problem} /> : null}
            </View>
        </MessageView>
    );
}
