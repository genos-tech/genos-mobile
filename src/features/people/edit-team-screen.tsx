/** The picture and the name of the team, for its owner and its editors. */
import { useRouter } from "expo-router";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { HEAD_PICTURE } from "@/components/profile";
import { TextField } from "@/components/text-field";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { bytesOf } from "@/platform/pick";
import { ApiError } from "@shared/api";
import type { Picked } from "@shared/outgoing";

import { EditForm, PictureField } from "./edit-form";
import { useSaving } from "./use-my-profile";
import { useTeam } from "./use-people";

export function EditTeamScreen() {
    const t = useMessages();
    const words = t.team;
    const router = useRouter();
    const data = useDataState();
    const admin = data.status === "ready" ? data.data.teamAdmin : null;
    const { team } = useTeam();
    const [written, setWritten] = useState<string | null>(null);
    const [picture, setPicture] = useState<Picked | null>(null);
    const { busy, problem, say, clear, run } = useSaving({
        ...words,
        failed: t.editProfile.failed,
        offline: t.editProfile.offline,
    });
    const name = written ?? team?.name ?? "";
    const renamed = written !== null && written.trim() !== team?.name;

    const save = () => {
        if (!name.trim()) return say(t.editProfile.nameEmpty);
        void run(
            async () => {
                // First what can be refused.
                if (renamed) await admin!.rename(name.trim());
                if (picture) {
                    await admin!.savePicture({ ...picture, bytes: await bytesOf(picture.uri) });
                }
            },
            () => {
                haptics.success();
                router.back();
            },
            (error) => (error instanceof ApiError && error.status === 409 ? words.nameTaken : null)
        );
    };

    return (
        <EditForm
            screen="edit-team"
            changed={renamed || !!picture}
            ready={!!admin && !!team}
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
                <Avatar
                    name={team?.name ?? ""}
                    kind="group"
                    size={HEAD_PICTURE}
                    path={team?.picture}
                />
            </PictureField>
            <TextField
                label={words.name}
                value={name}
                editable={!busy}
                onChangeText={(text) => {
                    clear();
                    setWritten(text);
                }}
            />
        </EditForm>
    );
}
