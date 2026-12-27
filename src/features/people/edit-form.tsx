/** A form over the page it changes. Nothing is changed before "Save", nor lost without a question. */
import { Stack, useRouter } from "expo-router";
import type { SFSymbol } from "expo-symbols";
import { type ReactNode, useEffect } from "react";
import { Alert, Image, View } from "react-native";

import { confirmButton } from "@/components/confirm-button";
import { FormScreen } from "@/components/form-screen";
import { Menu } from "@/components/menu";
import { HEAD_PICTURE } from "@/components/profile";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { discard } from "@/platform/pick";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, radius, spacing } from "@/theme";
import type { Picked } from "@shared/outgoing";

import { usePictureChoices } from "./choose-picture";
import { Problem } from "./problem";

export function EditForm({
    screen,
    changed,
    fresh,
    ready,
    busy,
    problem,
    save,
    saveIcon,
    saving,
    onSave,
    children,
}: {
    /** For the simulator job. */
    screen: string;
    changed: boolean;
    /** There is something to save although nothing was chosen here: it is new as it stands. */
    fresh?: boolean;
    /** Whether it can be saved as it is. */
    ready: boolean;
    busy: boolean;
    problem: string | null;
    /** What the button says, when it is not "Save". */
    save?: string;
    saving?: string;
    /** In place of the words, which then name the button for a screen reader. */
    saveIcon?: SFSymbol;
    onSave: () => void;
    children: ReactNode;
}) {
    const t = useMessages();
    const words = t.editProfile;
    const router = useRouter();
    const leave = () => {
        if (!changed) return router.back();
        Alert.alert(words.discard.title, undefined, [
            { text: words.discard.keep, style: "cancel" },
            { text: words.discard.discard, style: "destructive", onPress: () => router.back() },
        ]);
    };
    return (
        <>
            {/* What is written is not lost to a swipe. */}
            <Stack.Screen options={{ gestureEnabled: !changed && !busy }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.chat.close}
                    disabled={busy}
                    onPress={leave}
                />
            </Stack.Toolbar>
            <Stack.Toolbar placement="right">
                {saveIcon ? (
                    <Stack.Toolbar.Button
                        {...confirmButton(!(changed || fresh) || !ready || busy)}
                        icon={saveIcon}
                        accessibilityLabel={save ?? words.save}
                        onPress={onSave}
                    />
                ) : (
                    <Stack.Toolbar.Button
                        {...confirmButton(!(changed || fresh) || !ready || busy)}
                        onPress={onSave}
                    >
                        {busy ? (saving ?? words.saving) : (save ?? words.save)}
                    </Stack.Toolbar.Button>
                )}
            </Stack.Toolbar>
            <FormScreen onLayout={() => markScreenOpened(screen)}>
                <Problem text={problem} />
                {children}
            </FormScreen>
        </>
    );
}

/** The picture there is or the one just chosen, and the two ways to another. */
export function PictureField({
    picture,
    onPicture,
    busy,
    children,
}: {
    picture: Picked | null;
    onPicture: (picture: Picked) => void;
    busy: boolean;
    /** What is there now. */
    children: ReactNode;
}) {
    const words = useMessages().editProfile;
    const choices = usePictureChoices(onPicture);
    // The copy of the picture is not needed once it is sent, changed for another, or left.
    useEffect(() => () => void (picture && discard(picture.uri)), [picture]);
    return (
        <Menu
            label={words.picture}
            items={choices}
            disabled={busy}
            testPress="edit-picture"
            style={{ alignSelf: "center" }}
        >
            {(pressed) => (
                <View
                    style={{
                        alignItems: "center",
                        gap: spacing.sm,
                        padding: spacing.xs,
                        opacity: pressed ? 0.6 : 1,
                    }}
                >
                    {picture ? (
                        <Image
                            testID="new-picture"
                            source={{ uri: picture.uri }}
                            accessibilityIgnoresInvertColors
                            style={{
                                width: HEAD_PICTURE,
                                height: HEAD_PICTURE,
                                borderRadius: radius.full,
                            }}
                        />
                    ) : (
                        children
                    )}
                    <ThemedText style={{ color: colors.accentText }}>{words.picture}</ThemedText>
                </View>
            )}
        </Menu>
    );
}
