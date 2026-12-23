import type { SymbolViewProps } from "expo-symbols";

import type { MediaKind } from "@shared/body";

export const MEDIA_ICON: Record<MediaKind, SymbolViewProps["name"]> = {
    image: "photo",
    gif: "photo",
    video: "video",
    audio: "waveform",
    file: "doc",
    table: "tablecells",
    diagram: "flowchart",
};
