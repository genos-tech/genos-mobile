/** Where the background of one's camera is chosen: in the settings, and before a huddle. */
import { type ComponentProps } from "react";

import { MenuRow } from "@/components/menu-row";
import { useMessages } from "@/i18n";
import { BACKGROUNDS } from "@shared/huddle-prefs";

import { saveHuddlePrefs, useHuddlePrefs } from "./prefs";

type Row = ComponentProps<typeof MenuRow>;

export function BackgroundRow({ place, testPress }: Pick<Row, "place" | "testPress">) {
    const t = useMessages().huddle.settings;
    const { background } = useHuddlePrefs();
    return (
        <MenuRow
            place={place}
            onSheet
            name={t.background}
            value={t.backgrounds[background]}
            testPress={testPress}
            items={BACKGROUNDS.map((kind) => ({
                title: t.backgrounds[kind],
                chosen: kind === background,
                run: () => saveHuddlePrefs({ background: kind }),
            }))}
        />
    );
}
