/** One's own picture, name, job title and text. Nothing is changed before "Save". */
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { HEAD_PICTURE } from "@/components/profile";
import { ROW_START } from "@/components/rows";
import { FieldCard, TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { bytesOf } from "@/platform/pick";
import { colors, spacing } from "@/theme";
import { lengthOf, MOST, type ProfileChange } from "@shared/my-profile";
import type { Picked } from "@shared/outgoing";

import { EditForm, PictureField } from "./edit-form";
import { useMyProfile, useSaving } from "./use-my-profile";

type Fields = Pick<Required<ProfileChange>, "name" | "title" | "about">;

export function EditProfileScreen() {
    const t = useMessages();
    const words = t.editProfile;
    const router = useRouter();
    const { account, person, profile } = useMyProfile();
    /** What was written here. A field that was not touched follows what the server has. */
    const [written, setWritten] = useState<Partial<Fields>>({});
    const [picture, setPicture] = useState<Picked | null>(null);
    const { busy, problem, say, clear, run } = useSaving(words);
    const ready = !!person && !!profile;

    const now: Fields = {
        name: person?.name ?? account?.name ?? "",
        title: person?.title ?? "",
        about: person?.about ?? "",
    };
    const change = Object.fromEntries(
        Object.entries(written)
            .map(([key, value]) => [key, value.trim()] as const)
            .filter(([key, value]) => value !== now[key as keyof Fields])
    ) as Partial<Fields>;
    const changed = Object.keys(change).length > 0 || !!picture;
    const about = written.about ?? now.about;
    const aboutLength = lengthOf(about.trim());
    const tooLong = aboutLength > MOST.about;

    const write = (key: keyof Fields) => (text: string) => {
        clear();
        setWritten((before) => ({ ...before, [key]: text }));
    };
    const save = () => {
        if (change.name === "") return say(words.nameEmpty);
        void run(
            async () => {
                if (picture) {
                    const bytes = await bytesOf(picture.uri);
                    await profile!.savePicture({ ...picture, bytes });
                    // Not a second time, had the rest not been saved.
                    setPicture(null);
                }
                await profile!.save(change);
            },
            () => {
                haptics.success();
                router.back();
            }
        );
    };

    return (
        <EditForm
            screen="edit-profile"
            changed={changed}
            ready={ready && !tooLong}
            busy={busy}
            problem={problem}
            onSave={save}
        >
            <PictureField
                picture={picture}
                busy={busy}
                onPicture={(next) => {
                    clear();
                    setPicture(next);
                }}
            >
                <Avatar name={now.name} size={HEAD_PICTURE} userId={account?.userId} />
            </PictureField>
            <View style={{ gap: spacing.xs }}>
                <FieldCard>
                    <TextField
                        label={words.name}
                        value={written.name ?? now.name}
                        maxLength={MOST.name}
                        editable={!busy}
                        textContentType="name"
                        autoComplete="name"
                        onChangeText={write("name")}
                    />
                    <TextField
                        label={words.jobTitle}
                        value={written.title ?? now.title}
                        maxLength={MOST.title}
                        editable={!busy}
                        textContentType="jobTitle"
                        onChangeText={write("title")}
                    />
                    <TextField
                        label={words.about}
                        value={about}
                        multiline
                        editable={!busy}
                        onChangeText={write("about")}
                        style={{ minHeight: 110, textAlignVertical: "top" }}
                    />
                </FieldCard>
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        columnGap: spacing.sm,
                        paddingHorizontal: ROW_START,
                    }}
                >
                    <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                        {words.aboutHint}
                    </ThemedText>
                    <ThemedText
                        variant="footnote"
                        style={{
                            fontVariant: ["tabular-nums"],
                            ...(tooLong && { color: colors.danger }),
                        }}
                    >
                        {`${aboutLength} / ${MOST.about}`}
                    </ThemedText>
                </View>
            </View>
        </EditForm>
    );
}
