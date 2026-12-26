/**
 * The picture, the name, the code and the working days of a project, for its owner and editors, and
 * for the owner who can find it.
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { HEAD_PICTURE } from "@/components/profile";
import { ROW_START } from "@/components/rows";
import { FieldCard, TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { EditForm, PictureField } from "@/features/people/edit-form";
import { PrivacyCard } from "@/features/people/privacy-card";
import { useSaving } from "@/features/people/use-my-profile";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { bytesOf } from "@/platform/pick";
import { spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { format } from "@shared/format";
import type { Picked } from "@shared/outgoing";
import {
    canEditProject,
    canSetPrivacy,
    LONGEST_CODE,
    LONGEST_NAME,
    type ProjectChanges,
    readCode,
} from "@shared/project-admin";

import { DaysField } from "./days-field";
import { useProjectProfile } from "./use-project-profile";

export function EditProjectScreen({ id }: { id: number }) {
    const t = useMessages();
    const words = t.project.manage;
    const router = useRouter();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.projectAdmin : null;
    const { answer } = useProjectProfile(id);
    const project = answer === "gone" ? null : answer;
    /** What was set here. What was not touched follows what the server has. */
    const [written, setWritten] = useState<ProjectChanges>({});
    /** The working days as they were when the person first changed them. */
    const [daysWas, setDaysWas] = useState<number[] | null>(null);
    const [picture, setPicture] = useState<Picked | null>(null);
    const { busy, problem, say, clear, run } = useSaving({
        title: words.title,
        offline: t.editProfile.offline,
        failed: t.editProfile.failed,
        forbidden: words.forbidden,
    });

    const now: Required<ProjectChanges> = {
        name: project?.name ?? "",
        code: project?.code ?? "",
        workingDays: project?.workingDays ?? [],
        isPrivate: !!project?.isPrivate,
        isHidden: !!project?.isHidden,
    };
    const shown = { ...now, ...written };
    const wanted = {
        ...shown,
        name: shown.name.trim(),
        code: shown.code.trim().toUpperCase(),
        // The server shows it again when it is opened.
        isHidden: shown.isPrivate && shown.isHidden,
    };
    const change = Object.fromEntries(
        Object.entries(wanted).filter(
            ([key, value]) =>
                String(value) !== String(now[key as keyof ProjectChanges]) &&
                (key !== "workingDays" || String(value) !== String(daysWas ?? now.workingDays))
        )
    ) as ProjectChanges;
    const renewed = Object.keys(change).length > 0;

    const set = (next: ProjectChanges) => {
        clear();
        setWritten((before) => ({ ...before, ...next }));
    };
    const save = () => {
        if (!wanted.name) return say(t.editProfile.nameEmpty);
        if (change.code !== undefined && !readCode(change.code)) return say(words.codeWrong);
        void run(
            async () => {
                // First what can be refused.
                if (renewed) await admin!.edit(id, change, daysWas ?? undefined);
                if (picture) {
                    await admin!.savePicture(id, {
                        ...picture,
                        bytes: await bytesOf(picture.uri),
                    });
                }
            },
            () => {
                haptics.success();
                router.back();
            },
            (error) =>
                (change.name ?? change.code) !== undefined &&
                error instanceof ApiError &&
                error.status === 409
                    ? words.taken
                    : null
        );
    };

    return (
        <EditForm
            screen="edit-project"
            changed={renewed || !!picture}
            ready={!!admin && !!project && canEditProject(project, me)}
            busy={busy}
            // Somebody can archive it meanwhile.
            problem={project?.archived ? words.archived : problem}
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
                    name={now.name}
                    kind="project"
                    size={HEAD_PICTURE}
                    projectId={id}
                    path={project?.picture}
                />
            </PictureField>
            <View style={{ gap: spacing.xs }}>
                <FieldCard>
                    <TextField
                        label={words.name}
                        value={shown.name}
                        maxLength={LONGEST_NAME}
                        editable={!busy && !!project}
                        onChangeText={(name) => set({ name })}
                    />
                    <TextField
                        label={t.project.code}
                        value={shown.code}
                        maxLength={LONGEST_CODE}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        editable={!busy && !!project}
                        onChangeText={(code) => set({ code })}
                    />
                </FieldCard>
                <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                    {readCode(wanted.code)
                        ? format(words.codeHint, { code: wanted.code })
                        : words.codeWrong}
                </ThemedText>
            </View>
            {project ? (
                <DaysField
                    days={shown.workingDays}
                    disabled={busy}
                    onChange={(workingDays) => {
                        setDaysWas((was) => was ?? shown.workingDays);
                        set({ workingDays });
                    }}
                />
            ) : null}
            {project && canSetPrivacy(project, me) ? (
                <PrivacyCard
                    isPrivate={shown.isPrivate}
                    isHidden={wanted.isHidden}
                    busy={busy}
                    onChange={set}
                />
            ) : null}
        </EditForm>
    );
}
