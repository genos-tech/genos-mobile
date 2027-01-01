/**
 * How the person's huddles start on this phone. As on the web, the choices are kept on the device
 * and count from the next huddle.
 */
export const QUALITIES = ["low", "standard", "high"] as const;
export type Quality = (typeof QUALITIES)[number];
export const CAMERAS = ["front", "back"] as const;
export type CameraSide = (typeof CAMERAS)[number];
/** What stands behind the person. The names and the drawings are the web's. */
export const BACKGROUNDS = ["none", "blur", "shelves", "window", "hills", "shapes"] as const;
export type Background = (typeof BACKGROUNDS)[number];

export interface HuddlePrefs {
    joinMicrophone: boolean;
    joinCamera: boolean;
    /** The window with one's picture comes first when joining. A start always shows it. */
    checkOnJoin: boolean;
    camera: CameraSide;
    quality: Quality;
    /** Without headphones: over the speaker, or at the ear as a phone call. */
    speaker: boolean;
    background: Background;
}

/** What the call itself needs of them. */
export type CallPrefs = Pick<HuddlePrefs, "camera" | "quality" | "speaker">;

export const NEW_PREFS: HuddlePrefs = {
    joinMicrophone: true,
    joinCamera: false,
    checkOnJoin: true,
    camera: "front",
    quality: "standard",
    speaker: true,
    background: "none",
};

/** From what was kept. What means nothing any more is as on a new phone. */
export function readPrefs(text: unknown): HuddlePrefs {
    let kept: Record<string, unknown> = {};
    try {
        const value: unknown = JSON.parse(String(text));
        if (typeof value === "object" && value !== null) kept = value as typeof kept;
    } catch {
        // Nothing was kept.
    }
    const flag = (key: "joinMicrophone" | "joinCamera" | "checkOnJoin" | "speaker") =>
        typeof kept[key] === "boolean" ? kept[key] : NEW_PREFS[key];
    return {
        joinMicrophone: flag("joinMicrophone"),
        joinCamera: flag("joinCamera"),
        checkOnJoin: flag("checkOnJoin"),
        speaker: flag("speaker"),
        camera: CAMERAS.find((one) => one === kept.camera) ?? NEW_PREFS.camera,
        quality: QUALITIES.find((one) => one === kept.quality) ?? NEW_PREFS.quality,
        background: BACKGROUNDS.find((one) => one === kept.background) ?? NEW_PREFS.background,
    };
}
