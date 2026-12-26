/** A project's name in a bar, which opens the project's page. */
import { SymbolView } from "expo-symbols";

import { BarLink } from "@/components/bar-link";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, useLargeText } from "@/theme";

/** Of a project's tasks: one button before the title, and three after it. */
const TASK_BUTTONS = 248;
/** At the large text sizes the system draws the bar's buttons wider. */
const TASK_BUTTONS_LARGE = 264;

export function ProjectTitle({
    id,
    name,
    starred = false,
}: {
    id: number;
    name: string;
    starred?: boolean;
}) {
    const t = useMessages();
    const large = useLargeText();
    return (
        <BarLink
            to={`/project/${id}/profile`}
            name={name}
            hint={t.project.about}
            buttons={large ? TASK_BUTTONS_LARGE : TASK_BUTTONS}
            after={
                starred ? <SymbolView name="star.fill" size={13} tintColor={colors.warn} /> : null
            }
        >
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
        </BarLink>
    );
}
