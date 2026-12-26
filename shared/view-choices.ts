/**
 * What a page of the web app shown in the app was set to show: the board's filters and the
 * dashboard's open sections. The web view keeps nothing from one opening to the next, so the app
 * does, for each team, in its encrypted database, which signing out erases.
 *
 * Choices only, never what a person wrote. The web app has the same list of keys.
 */

const KEPT = [
    /^taskFilters:(board|table):\d{1,12}$/,
    /^genos\.taskStats\.(moreAnalytics|teamLoad)\.[\w-]{1,64}$/,
];
export const LONGEST_CHOICE = 4_000;
/** A board each; the ones changed longest ago go first. */
const MOST = 100;

export const isViewChoice = (key: string): boolean => KEPT.some((one) => one.test(key));

export type Choices = Record<string, string>;

export interface ChoiceStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const fits = (value: unknown): value is string =>
    typeof value === "string" && value.length <= LONGEST_CHOICE;

export function createViewChoices(options: {
    store: ChoiceStore;
    teamId: string;
    onError?: (error: unknown) => void;
}) {
    const { store, teamId, onError = () => {} } = options;
    const mark = `web.choices.${teamId}`;
    let chosen: Choices = {};
    const listeners = new Set<() => void>();
    const set = (next: Choices) => {
        chosen = next;
        listeners.forEach((listener) => listener());
    };

    return {
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        get: (): Choices => chosen,

        /** What is on the device. */
        async open() {
            try {
                const kept = JSON.parse((await store.mark(mark)) ?? "{}") as object;
                set(
                    Object.fromEntries(
                        Object.entries(kept).filter(
                            (one): one is [string, string] => isViewChoice(one[0]) && fits(one[1])
                        )
                    )
                );
            } catch (error) {
                onError(error);
            }
        },

        /** What a page says a key holds now; null: nothing. */
        keep(key: string, value: string | null) {
            if (!isViewChoice(key) || (value !== null && !fits(value))) return;
            if ((chosen[key] ?? null) === value) return;
            const others = Object.entries(chosen).filter(([one]) => one !== key);
            if (value !== null) others.push([key, value]);
            set(Object.fromEntries(others.slice(-MOST)));
            void store.setMark(mark, JSON.stringify(chosen)).catch(onError);
        },
    };
}

export type ViewChoices = ReturnType<typeof createViewChoices>;
