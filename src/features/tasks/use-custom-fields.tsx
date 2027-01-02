/** The rows of the fields a project added to its tasks. */
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Platform } from "react-native";

import { Avatar } from "@/components/avatar";
import { openDay } from "@/features/pick/day";
import { Named } from "@/features/pick/option";
import { openPick } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { ask } from "@/platform/android-sheet";
import { useTimes } from "@/i18n/time";
import { useIconScale } from "@/theme";
import { working } from "@/features/working/working";
import type { Person } from "@shared/mentions";
import type { CustomField, FieldChange, TaskPage } from "@shared/task-server";

import { TagChip } from "./tag-chip";
import { whyNot } from "./use-edits";
import { useOffline, useTasks } from "./use-tasks";

export interface CustomRow {
    field: CustomField;
    value: string;
    empty: boolean;
    /** The chosen options of a tag field. */
    tags: { name: string; color: string; textColor: string }[];
    change: () => void;
}

export function useCustomFields(task: TaskPage["task"] | undefined): CustomRow[] {
    const t = useMessages();
    const times = useTimes();
    const tasks = useTasks();
    const offline = useOffline();
    const router = useRouter();
    const scale = useIconScale();
    const [fields, setFields] = useState<CustomField[]>([]);
    const [people, setPeople] = useState<Person[]>([]);
    const { id = "", projectId = null, values } = task ?? {};

    useEffect(() => {
        if (!tasks || offline || projectId === null) return;
        let here = true;
        void tasks
            .beside(id, `fields:${projectId}`, (server) => server.customFields(projectId))
            .then(async (found) => {
                if (!here) return;
                setFields(found);
                if (!found.some(({ type }) => type === "member")) return;
                const known = await tasks.people(projectId);
                if (here && known) setPeople(known);
            })
            // The task is read without them.
            .catch(() => {});
        return () => {
            here = false;
        };
    }, [tasks, offline, id, projectId]);

    if (!values) return [];
    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    const save = (field: CustomField, change: FieldChange) => {
        void working("saving", async () =>
            tasks?.relate(id, (server) => server.setValue(id, field.id, change))
        ).catch((error: unknown) => say(whyNot(error)));
    };
    const change = (field: CustomField) => {
        if (!tasks || tasks.isOffline()) return say("offline");
        const now = values[field.id];
        const word = typeof now === "string" ? now : "";
        if (field.type === "text" && Platform.OS === "android") {
            // Android has no field of the system's for a line of text; the app draws one.
            ask({
                kind: "line",
                title: field.name,
                value: word,
                save: t.tasks.save,
                cancel: t.chat.cancel,
                done: (next) => save(field, { value: next }),
            });
        } else if (field.type === "text") {
            Alert.prompt?.(
                field.name,
                undefined,
                [
                    { text: t.chat.cancel, style: "cancel" },
                    {
                        text: t.tasks.save,
                        onPress: (next?: string) => save(field, { value: next ?? "" }),
                    },
                ],
                "plain-text",
                word
            );
        } else if (field.type === "date") {
            openDay(router, {
                title: field.name,
                day: word || null,
                none: t.tasks.nothing,
                onPick: (day) => save(field, { value: day }),
            });
        } else if (field.type === "member") {
            openPick(router, {
                title: field.name,
                search: t.newChat.search,
                people: true,
                options: [
                    {
                        key: "",
                        name: t.tasks.nobody,
                        selected: !word,
                        shown: <Named mark={null} name={t.tasks.nobody} />,
                    },
                    ...people.map((person) => ({
                        key: person.userId,
                        name: person.name,
                        selected: person.userId === word,
                        shown: (
                            <Named
                                mark={
                                    <Avatar
                                        name={person.name}
                                        size={28 * scale}
                                        userId={person.userId}
                                    />
                                }
                                name={person.name}
                            />
                        ),
                    })),
                ],
                onPick: (key) => save(field, { value: key }),
            });
        } else {
            const on = new Set(Array.isArray(now) ? now : []);
            openPick(router, {
                title: field.name,
                search: t.tasks.searchTags,
                none: t.tasks.noTags,
                multiple: true,
                options: field.options.map((option) => ({
                    key: option.id,
                    name: option.label,
                    selected: on.has(option.id),
                    shown: <TagChip tag={{ ...option, name: option.label }} />,
                })),
                onPick: (key) => {
                    if (on.delete(key)) save(field, { add: [], remove: [key] });
                    else {
                        on.add(key);
                        save(field, { add: [key], remove: [] });
                    }
                },
            });
        }
    };

    return fields.map((field) => {
        const now = values[field.id];
        const tags =
            field.type === "tag" && Array.isArray(now)
                ? field.options
                      .filter((option) => now.includes(option.id))
                      .map((option) => ({ ...option, name: option.label }))
                : [];
        const word = typeof now === "string" ? now : "";
        const value =
            field.type === "tag"
                ? tags.map((tag) => tag.name).join(", ")
                : field.type === "member"
                  ? (people.find((one) => one.userId === word)?.name ?? (word && t.tasks.someone))
                  : field.type === "date" && word
                    ? times.date(word)
                    : word;
        return {
            field,
            value: value || t.tasks.nothing,
            empty: !value,
            tags,
            change: () => change(field),
        };
    });
}
