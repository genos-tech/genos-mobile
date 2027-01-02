import { router } from "expo-router";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors } from "@/theme";
import { format } from "@shared/format";
import type { Project } from "@shared/projects";

const SIZE = 34;
const GAP = 12;

export const openProject = (id: number) => router.push(`/project/${id}`);

export function ProjectLine({ project, first, last }: Place & { project: Project }) {
    const t = useMessages();
    const open = project.open ? format(t.tasks.openCount, { n: project.open }) : "";
    const late = project.late ? format(t.tasks.lateCount, { n: project.late }) : "";
    return (
        <CardRow
            first={first}
            last={last}
            indent={SIZE + GAP}
            label={[project.name, open, late].filter(Boolean).join(", ")}
            onPress={() => openProject(project.id)}
            style={{ flexDirection: "row", alignItems: "center", gap: GAP, paddingVertical: 11 }}
        >
            <Avatar name={project.name} kind="project" size={SIZE} projectId={project.id} />
            <View style={{ flex: 1 }}>
                <ThemedText style={{ fontWeight: "500" }}>{project.name}</ThemedText>
                {open ? (
                    <ThemedText variant="footnote">
                        {open}
                        {late ? (
                            <ThemedText variant="footnote" style={{ color: colors.danger }}>
                                {` · ${late}`}
                            </ThemedText>
                        ) : null}
                    </ThemedText>
                ) : null}
            </View>
            <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={14} />
        </CardRow>
    );
}
