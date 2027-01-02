/** A project's name in a bar, which opens the project's page. */
import { SymbolView } from "expo-symbols";

import { BarLink } from "@/components/bar-link";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, useLargeText } from "@/theme";

/**
 * Of a project's tasks: one button before the title, and two or three after it. The number is the
 * room they take; at the large text sizes the system draws the bar's buttons wider.
 */
const BUTTONS = { two: [196, 212], three: [248, 264] } as const;

export function ProjectTitle({
    id,
    name,
    starred = false,
    third = false,
}: {
    id: number;
    name: string;
    starred?: boolean;
    /** The bar has a third button after the name. */
    third?: boolean;
}) {
    const t = useMessages();
    const large = useLargeText();
    return (
        <BarLink
            to={`/project/${id}/profile`}
            name={name}
            hint={t.project.about}
            buttons={BUTTONS[third ? "three" : "two"][large ? 1 : 0]}
            after={
                starred ? <SymbolView name="star.fill" size={13} tintColor={colors.warn} /> : null
            }
        >
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText
                variant="headline"
                numberOfLines={1}
                // A Japanese name has no space to break at: a little smaller beats cut off.
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                maxFontSizeMultiplier={1.2}
            >
                {name}
            </ThemedText>
        </BarLink>
    );
}
