import { ChoiceChip } from "@/components/choice-chip";

import { tagColors } from "./tag-chip";
import { useTodos } from "./use-todos";

/** The tag a new to-do gets in quick capture. A tap takes it off, or puts it back. */
export function CaptureTagChip({
    id,
    selected,
    onPress,
}: {
    id: number;
    selected: boolean;
    onPress: () => void;
}) {
    const tag = useTodos(false).tags.find((one) => one.id === id);
    if (!tag) return null;
    return (
        <ChoiceChip name={tag.name} tint={tagColors(tag)} selected={selected} onPress={onPress} />
    );
}
