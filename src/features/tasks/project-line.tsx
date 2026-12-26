import { router } from "expo-router";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { colors } from "@/theme";
import type { Project } from "@shared/projects";

const SIZE = 34;
const GAP = 12;

export const openProject = (id: number) => router.push(`/project/${id}`);

export function ProjectLine({ project, first, last }: Place & { project: Project }) {
    return (
        <CardRow
            first={first}
            last={last}
            indent={SIZE + GAP}
            label={project.name}
            onPress={() => openProject(project.id)}
            style={{ flexDirection: "row", alignItems: "center", gap: GAP, paddingVertical: 11 }}
        >
            <Avatar name={project.name} kind="project" size={SIZE} projectId={project.id} />
            <View style={{ flex: 1 }}>
                <ThemedText style={{ fontWeight: "500" }}>{project.name}</ThemedText>
            </View>
            <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={14} />
        </CardRow>
    );
}
