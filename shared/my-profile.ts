/** What a person changes about themselves: their status, picture, name, job title and text. */
import { ApiError, type FileApi } from "./api";
import type { FormFile } from "./form-body";
import type { ProfilePictures, TeamPerson } from "./profile-pictures";

/** As many characters as the server keeps. */
export const MOST = { name: 50, title: 50, about: 500, status: 50 };

/** Counted as the server counts: an emoji of one sign is one. */
export const lengthOf = (text: string): number => [...text].length;

export type ProfileChange = Partial<
    Pick<TeamPerson, "name" | "title" | "about" | "status" | "statusUntil" | "offlineForced">
>;

const FIELDS = {
    name: "username",
    title: "role",
    about: "about_me",
    status: "custom_status",
    statusUntil: "custom_status_expiry",
    offlineForced: "is_offline_forced",
} as const satisfies Record<keyof ProfileChange, string>;

// One emoji with all that belongs to it: a colour of skin, a flag, several joined to one.
const EMOJI =
    /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)(?:[\u{E0020}-\u{E007F}]+)?/u;

/** The web app keeps both in one text: "🌴 On Holiday". */
export function splitStatus(status: string): { emoji: string; text: string } {
    const emoji = EMOJI.exec(status)?.[0] ?? "";
    return { emoji, text: status.slice(emoji.length).trim() };
}

export const joinStatus = (emoji: string, text: string): string =>
    [emoji, text.trim()].filter(Boolean).join(" ");

const MINUTE = 60_000;
export type StatusEnd = "never" | "minutes" | "hour" | "hours" | "today" | "week";

/** The same choices as in the web app. "week" ends with the coming Friday. */
export function statusEnd(end: StatusEnd, now: number): number | null {
    const midnightIn = (days: number) => {
        const day = new Date(now);
        day.setHours(0, 0, 0, 0);
        day.setDate(day.getDate() + days);
        return day.getTime();
    };
    switch (end) {
        case "never":
            return null;
        case "minutes":
            return now + 30 * MINUTE;
        case "hour":
            return now + 60 * MINUTE;
        case "hours":
            return now + 240 * MINUTE;
        case "today":
            return midnightIn(1);
        case "week":
            return midnightIn(((5 - new Date(now).getDay() + 7) % 7) + 1);
    }
}

/** When it ends, for showing: the end of a day is its last minute, not the next day's first. */
export const lastMoment = (until: number) =>
    new Date(until).setHours(0, 0, 0, 0) === until ? until - MINUTE : until;

/** What a person has now: a status is over when its time is. */
export const statusNow = (
    person: Pick<TeamPerson, "status" | "statusUntil"> | null | undefined,
    now: number
): string => (person && !(person.statusUntil && person.statusUntil <= now) ? person.status : "");

export type MyProfile = ReturnType<typeof createMyProfile>;

export function createMyProfile(options: {
    /** Null in a build with no servers: a change is then on the device only. */
    api: FileApi | null;
    userId: string;
    people: Pick<ProfilePictures, "change">;
    /** Their name is also part of the sign-in. */
    onName: (name: string) => void;
    /** Tells the others at once. Without it they learn of it within a minute. */
    onChanged: () => void;
}) {
    const { api, userId, people, onName, onChanged } = options;
    return {
        /** Only what is given is changed. Fails as any request does. */
        async save(change: ProfileChange): Promise<void> {
            const entries = Object.entries(change) as [
                keyof ProfileChange,
                string | number | boolean | null,
            ][];
            if (!entries.length) return;
            await api?.put("/api/v2/user/profile/", {
                user_id: userId,
                ...Object.fromEntries(
                    entries.map(([key, value]) => [
                        FIELDS[key],
                        typeof value === "number" ? new Date(value).toISOString() : value,
                    ])
                ),
            });
            people.change(userId, change);
            if (change.name !== undefined) onName(change.name);
            onChanged();
        },

        async savePicture(file: Omit<FormFile, "field">): Promise<void> {
            if (!api) return;
            const answer = await api.putFile<{ profile_image_file_name?: unknown }>(
                "/api/v2/user/profile/image/",
                { ...file, field: "user_profile_image" }
            );
            const picture = answer?.profile_image_file_name;
            if (typeof picture !== "string") throw new ApiError("server");
            people.change(userId, { picture });
            onChanged();
        },
    };
}
