import { Chips } from "@/components/chips";
import { useMessages } from "@/i18n";
import { type ChatFilter, FILTERS } from "@shared/chat-row";

export function FilterChips({
    value,
    onChange,
}: {
    value: ChatFilter;
    onChange: (filter: ChatFilter) => void;
}) {
    const t = useMessages();
    return (
        <Chips
            value={value}
            onChange={onChange}
            options={(Object.keys(FILTERS) as ChatFilter[]).map((filter) => ({
                value: filter,
                label: t.chats.filters[filter],
            }))}
        />
    );
}
