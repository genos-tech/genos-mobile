/**
 * What a page of the web app looked like as it opened (MIP-3847), kept on the device to show at
 * once the next time, until the page itself is drawn. A picture and nothing else: there is nothing
 * in it that could be saved back over newer data. It lies in the encrypted database, which goes
 * with a sign-out.
 */
export interface PagePicture {
    /** Base64. */
    png: string;
    /** In points. */
    width: number;
    height: number;
    /** The app's appearance and text size when it was taken: only for the same ones. */
    look: string;
    /** What the bar of the screen said. */
    title: string;
}

export interface PagePictureStore {
    taskPage(key: string): Promise<{ at: number; value: unknown } | null>;
    putTaskPage(
        key: string,
        at: number,
        value: unknown,
        most?: { like: string; count: number }
    ): Promise<void>;
    removeTaskPage(key: string): Promise<void>;
}

const PREFIX = "picture:";
/** Pictures of a project's pages: they go when the person is no longer in the project. */
export const PROJECT_PICTURE = `${PREFIX}project:`;
/** Pictures that stay on the device. One takes about 0.3 MB. */
export const KEEP_PICTURES = 12;
/** In characters. A page that needs more is not kept. */
export const MOST_PICTURE = 2_000_000;
/** An older one says too little of what is there now. */
export const OLDEST_PICTURE_MS = 30 * 24 * 60 * 60 * 1000;

/** `path` as in `web-address.ts`: with the team, the language and the view. */
export function pictureKey(path: string): string {
    const project = /\/workspace\/tasks\/project\/(\d+)/.exec(path)?.[1];
    return project ? `${PROJECT_PICTURE}${project}:${path}` : `${PREFIX}page:${path}`;
}

const isPicture = (value: unknown): value is PagePicture => {
    const { png, width, height, look, title } = (value ?? {}) as Record<string, unknown>;
    return (
        typeof png === "string" &&
        typeof width === "number" &&
        typeof height === "number" &&
        typeof look === "string" &&
        typeof title === "string"
    );
};

export type PagePictures = ReturnType<typeof createPagePictures>;

export function createPagePictures({
    store,
    now = Date.now,
    onError = () => {},
}: {
    store: PagePictureStore;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    let stopped = false;
    return {
        /** Never rejects: without a picture the page shows as it always did. */
        async read(path: string): Promise<PagePicture | null> {
            try {
                const kept = await store.taskPage(pictureKey(path));
                if (!kept || !isPicture(kept.value)) return null;
                return now() - kept.at > OLDEST_PICTURE_MS ? null : kept.value;
            } catch (error) {
                onError(error);
                return null;
            }
        },
        /** Whether it is kept. */
        async keep(path: string, picture: PagePicture): Promise<boolean> {
            // A sign-out while it was taken.
            if (stopped || picture.png.length > MOST_PICTURE) return false;
            try {
                await store.putTaskPage(pictureKey(path), now(), picture, {
                    like: PREFIX,
                    count: KEEP_PICTURES,
                });
                return true;
            } catch (error) {
                onError(error);
                return false;
            }
        },
        async remove(path: string): Promise<void> {
            if (stopped) return;
            await store.removeTaskPage(pictureKey(path)).catch(onError);
        },
        stop() {
            stopped = true;
        },
    };
}

/** What `PAGE_LOOK` found. */
export interface PageLook {
    visit: string | null;
    /** The same for a page that stands as before: its place, its open tabs and what lies over it. */
    stands: string;
    /** Scrolled, being typed in or not fully there: not how the page opens. */
    moved: boolean;
}

/**
 * Looks at the page, in the page: the body of a function that gives a `PageLook` as text. The page
 * is only read.
 */
export const PAGE_LOOK = `
const all = (what) => [...document.querySelectorAll(what)];
const typed = document.activeElement;
const moved =
    all("*").some(
        (one) =>
            one.scrollTop > 1 ||
            // A row of tabs brings the open one into view by itself.
            (Math.abs(one.scrollLeft) > 1 &&
                !one.closest('[role="tablist"]') &&
                !one.querySelector('[role="tablist"]'))
    ) ||
    !!typed?.matches('input, textarea, [contenteditable="true"]') ||
    all('[aria-busy="true"], .MuiSkeleton-root').length > 0;
return JSON.stringify({
    visit: sessionStorage.getItem("genos-web-part-visit"),
    stands: JSON.stringify([
        location.pathname + location.search,
        all('[role="tab"][aria-selected="true"]').map((tab) => tab.textContent),
        all('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]').length,
    ]),
    moved,
});
`;

/**
 * Whether a picture shows how the page of `visit` opens. `first`: how that page stood when it was
 * pictured the first time. The picture is taken between the two looks.
 */
export function readLook(
    before: string,
    after: string,
    visit: number,
    first: string | null
): string | null {
    if (before !== after) return null;
    try {
        const look = JSON.parse(before) as PageLook;
        if (look.moved || look.visit !== String(visit)) return null;
        return first === null || look.stands === first ? look.stands : null;
    } catch {
        return null;
    }
}
