/** The picture, the name and the text of a group, and who can find it: for its owner and editors. */
import { useRouter } from "expo-router";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { HEAD_PICTURE } from "@/components/profile";
import { TextField } from "@/components/text-field";
import { useDataState } from "@/features/data/data";
import { EditForm, PictureField } from "@/features/people/edit-form";
import { useSaving } from "@/features/people/use-my-profile";
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { bytesOf } from "@/platform/pick";
import {
    canEditGroup,
    canOpenGroup,
    type GroupChanges,
    LONGEST_DESCRIPTION,
    LONGEST_NAME,
} from "@shared/chat-admin";
import type { Picked } from "@shared/outgoing";

import { useChatProfile } from "./use-chat-profile";

export function EditGroupScreen({ id }: { id: string }) {
    const t = useMessages();
    const words = t.chatPage.manage;
    const router = useRouter();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.chatAdmin : null;
    const { answer } = useChatProfile(id);
    const group = answer === "gone" ? null : answer;
    /** What was set here. What was not touched follows what the server has. */
    const [written, setWritten] = useState<GroupChanges>({});
    const [picture, setPicture] = useState<Picked | null>(null);
    const { busy, problem, say, clear, run } = useSaving({
        title: words.title,
        offline: t.editProfile.offline,
        failed: t.editProfile.failed,
        forbidden: words.forbidden,
    });

    const now: Required<GroupChanges> = {
        title: group?.title ?? "",
        description: group?.description ?? "",
        isPrivate: !!group?.isPrivate,
        isHidden: !!group?.isHidden,
    };
    const shown = { ...now, ...written };
    // The server shows it again when it is opened.
    const isHidden = shown.isPrivate && shown.isHidden;
    const wanted = {
        title: shown.title.trim(),
        description: shown.description.trim(),
        isPrivate: shown.isPrivate,
        isHidden,
    };
    const change = Object.fromEntries(
        Object.entries(wanted).filter(([key, value]) => value !== now[key as keyof GroupChanges])
    ) as GroupChanges;
    const renewed = Object.keys(change).length > 0;

    const set = (next: GroupChanges) => {
        clear();
        setWritten((before) => ({ ...before, ...next }));
    };
    const save = () => {
        if (!wanted.title) return say(t.editProfile.nameEmpty);
        void run(
            async () => {
                if (picture) {
                    const bytes = await bytesOf(picture.uri);
                    await admin!.savePicture(id, { ...picture, bytes });
                    // Not a second time, had the rest not been saved.
                    setPicture(null);
                }
                if (renewed) await admin!.edit(id, change);
            },
            () => {
                haptics.success();
                router.back();
            }
        );
    };

    return (
        <EditForm
            screen="edit-group"
            changed={renewed || !!picture}
            ready={!!admin && !!group && canEditGroup(group, me)}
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
                <Avatar name={now.title} kind="group" size={HEAD_PICTURE} path={group?.picture} />
            </PictureField>
            <TextField
                label={words.name}
                value={shown.title}
                maxLength={LONGEST_NAME}
                editable={!busy && !!group}
                onChangeText={(title) => set({ title })}
            />
            <TextField
                label={words.description}
                value={shown.description}
                maxLength={LONGEST_DESCRIPTION}
                multiline
                editable={!busy && !!group}
                onChangeText={(description) => set({ description })}
                style={{ minHeight: 88, textAlignVertical: "top" }}
            />
            {group ? (
                <Card>
                    {canOpenGroup(group, me) ? (
                        <SwitchRow
                            first
                            title={words.private}
                            hint={words.privateHint}
                            value={shown.isPrivate}
                            disabled={busy}
                            onChange={(isPrivate) => set({ isPrivate })}
                        />
                    ) : null}
                    <SwitchRow
                        first={!canOpenGroup(group, me)}
                        title={words.hidden}
                        hint={shown.isPrivate ? words.hiddenHint : words.hiddenNeedsPrivate}
                        value={isHidden}
                        disabled={busy || !shown.isPrivate}
                        onChange={(hidden) => set({ isHidden: hidden })}
                    />
                </Card>
            ) : null}
        </EditForm>
    );
}
