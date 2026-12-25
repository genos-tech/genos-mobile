/**
 * The top bar's buttons and menu for a page of the web app (`Bar` in `shared/web-part.ts`): the
 * page says what it can do, the phone draws it with its own buttons, menu and symbols.
 */
import { Stack } from "expo-router";
import type { SFSymbol } from "sf-symbols-typescript";

import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { Bar, BarItem } from "@shared/web-part";

/** One meaning, one symbol, as on the app's own screens and the web. */
const SYMBOLS: Record<string, SFSymbol> = {
    add: "plus",
    ai: "sparkles",
    archive: "archivebox",
    child: "doc.badge.plus",
    code: "chevron.left.forwardslash.chevron.right",
    comments: "bubble.left",
    compose: "square.and.pencil",
    dashboard: "square.grid.2x2",
    delete: "trash",
    export: "square.and.arrow.up",
    fields: "slider.horizontal.3",
    folder: "folder",
    graph: "point.3.connected.trianglepath.dotted",
    history: "clock.arrow.circlepath",
    import: "square.and.arrow.down",
    info: "info.circle",
    link: "link",
    list: "list.bullet",
    members: "person.2",
    mute: "bell.slash",
    "new-project": "folder.badge.plus",
    open: "arrow.up.forward.square",
    reload: "arrow.clockwise",
    report: "exclamationmark.bubble",
    share: "person.crop.circle.badge.plus",
    statuses: "circle.lefthalf.filled",
    tag: "tag",
    task: "list.bullet.clipboard",
    tasks: "checklist",
    template: "square.on.square",
    unmute: "bell",
    wrap: "arrow.turn.down.left",
};

/** An icon the web added after this build has no symbol here; the line keeps its words. */
export const symbolOf = (item: BarItem): SFSymbol | undefined =>
    Object.hasOwn(SYMBOLS, item.icon) ? SYMBOLS[item.icon] : undefined;

export function PageBar({ bar, press }: { bar: Bar; press: (id: string) => void }) {
    const t = useMessages();
    if (bar.buttons.length === 0 && bar.menu.length === 0) return null;
    const tap = (item: BarItem) => () => {
        if (item.on !== undefined) haptics.selection();
        press(item.id);
    };
    return (
        <Stack.Toolbar placement="right">
            {bar.buttons.map((item) => (
                <Stack.Toolbar.Button
                    key={item.id}
                    icon={symbolOf(item) ?? "circle"}
                    accessibilityLabel={item.label}
                    disabled={item.disabled}
                    selected={item.on}
                    onPress={tap(item)}
                >
                    {item.badge ? (
                        <Stack.Toolbar.Badge>{String(item.badge)}</Stack.Toolbar.Badge>
                    ) : null}
                </Stack.Toolbar.Button>
            ))}
            {bar.menu.length > 0 ? (
                <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t.tasks.more}>
                    {bar.menu.map((section) => (
                        <Stack.Toolbar.Menu key={section[0]?.id} inline>
                            {section.map((item) => (
                                <Stack.Toolbar.MenuAction
                                    key={item.id}
                                    icon={symbolOf(item)}
                                    isOn={item.on}
                                    destructive={item.danger}
                                    disabled={item.disabled}
                                    onPress={tap(item)}
                                >
                                    {item.label}
                                </Stack.Toolbar.MenuAction>
                            ))}
                        </Stack.Toolbar.Menu>
                    ))}
                </Stack.Toolbar.Menu>
            ) : null}
        </Stack.Toolbar>
    );
}
