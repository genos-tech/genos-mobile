/** A project's name in a bar, which opens the project's page. */
import { BarLink } from "@/components/bar-link";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";

/** Of a project's tasks: one button before the title, and three after it. */
const TASK_BUTTONS = 232;

export function ProjectTitle({ id, name }: { id: number; name: string }) {
    const t = useMessages();
    return (
        <BarLink
            to={`/project/${id}/profile`}
            name={name}
            hint={t.project.about}
            buttons={TASK_BUTTONS}
        >
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
        </BarLink>
    );
}
