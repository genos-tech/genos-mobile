/** A tag of the to-dos in the look of every tag of the app: the color the person gave it. */
import { TagChip } from "@/features/tasks/tag-chip";
import type { PickOption } from "@/features/pick/pick";
import { PLAIN_TAG } from "@/theme";
import type { TodoTag } from "@shared/todo-server";
import { textColorOn } from "@shared/todo-server";

/** Its ground and the words on it, black or white, as on the web. */
export function tagColors({ color }: Pick<TodoTag, "color">) {
    const ground = color || PLAIN_TAG;
    return { ground, words: textColorOn(ground) };
}

export function TodoTagChip({
    tag,
    oneLine,
}: {
    tag: Pick<TodoTag, "name" | "color">;
    oneLine?: boolean;
}) {
    const { ground, words } = tagColors(tag);
    return <TagChip tag={{ name: tag.name, color: ground, textColor: words }} oneLine={oneLine} />;
}

/** The tags as the choices of a sheet. */
export const tagOptions = (tags: TodoTag[], chosen: number | null): PickOption[] =>
    tags.map((tag) => ({
        key: String(tag.id),
        name: tag.name,
        selected: tag.id === chosen,
        shown: <TodoTagChip tag={tag} />,
    }));
