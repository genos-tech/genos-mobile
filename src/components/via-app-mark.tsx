import { Image, useWindowDimensions } from "react-native";

import { useMessages } from "@/i18n";
import { format } from "@shared/format";
import { type ViaApp, VIA_APP_NAMES } from "@shared/via-app";

import chatgpt from "../../assets/ai-apps/chatgpt.png";
import claude from "../../assets/ai-apps/claude.png";
import cursor from "../../assets/ai-apps/cursor.png";
import windsurf from "../../assets/ai-apps/windsurf.png";

const MARKS = { claude, chatgpt, cursor, windsurf };

/** Beside words it grows with them, up to this. */
const MOST = 2;

/**
 * The round mark of the AI app something was written through, as the web shows it. The colors are
 * in the picture, so it reads on light and on dark.
 */
export function ViaAppMark({
    app,
    size = 16,
    fixed,
    spoken,
}: {
    app: ViaApp;
    size?: number;
    /** It stands where a picture of a set size stands. */
    fixed?: boolean;
    /** The row around it says it: it is not a stop of its own. */
    spoken?: boolean;
}) {
    const t = useMessages();
    const { fontScale } = useWindowDimensions();
    const side = fixed ? size : size * Math.min(MOST, Math.max(1, fontScale));
    return (
        <Image
            testID={`via-${app}`}
            source={MARKS[app]}
            accessible={!spoken}
            accessibilityRole="image"
            accessibilityLabel={format(t.inbox.words.said.via, { app: VIA_APP_NAMES[app] })}
            style={{ width: side, height: side }}
        />
    );
}
