/**
 * The picture of who did something: a tap opens their page. In a list whose picture stands for the
 * row itself (a chat, a task, something found) the plain `Avatar` is used, and the row wins.
 */
import type { ComponentProps } from "react";

import { Avatar } from "@/components/avatar";
import { Press } from "@/components/press";
import { useMessages } from "@/i18n";
import { MIN_TOUCH } from "@/theme";

import { openPerson } from "./open-person";

export function Face({
    alone,
    onLongPress,
    ...avatar
}: Omit<ComponentProps<typeof Avatar>, "kind" | "projectId"> & {
    /**
     * In no row that a screen reader reads as one. Such a row has the same as one of its actions,
     * and this is then only for the finger.
     */
    alone?: boolean;
    /** Of what it stands in: it takes the touch from that. */
    onLongPress?: () => void;
}) {
    const t = useMessages();
    const { userId, name, size } = avatar;
    if (!userId) return <Avatar {...avatar} />;
    return (
        <Press
            accessible={!!alone}
            accessibilityRole={alone ? "button" : undefined}
            accessibilityLabel={alone ? `${name}, ${t.person.title}` : undefined}
            // The picture stays as small as it is, and the finger has room.
            hitSlop={Math.max(0, (MIN_TOUCH - size) / 2)}
            onPress={() => openPerson(userId, name)}
            onLongPress={onLongPress}
            style={{ alignSelf: "flex-start" }}
            dim={0.8}
        >
            <Avatar {...avatar} />
        </Press>
    );
}
