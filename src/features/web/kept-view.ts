/**
 * The one web view the app keeps (MIP-3847): which screen has it, which page it was last sent to,
 * and whether that page shows. All in memory, nothing on the phone.
 *
 * The screen that was in front last has the view. When it goes, the one in front before it gets it
 * back. Every change of screen or page is a new `visit`, and a screen shows the view only when the
 * page of the current visit has said that it is there: so no screen ever shows another's page.
 */
import { useSyncExternalStore } from "react";

import type { Taken } from "@/platform/page-picture";
import type { StoredNote } from "@shared/kept-web";
import type { Bar } from "@shared/web-part";

export interface KeptScreen {
    /** The name of the screen's place for the view. */
    key: string;
    /** For whom and in which language: a view serves one of these only. */
    owner: string;
    /** The page, by path. */
    path: string;
}

/** What the page asks of the screen that has it. */
export interface KeptHandlers {
    openLink: (url: string) => void;
    close: () => void;
    /** What the top bar of the screen is to hold, and the way to say which was tapped. */
    bar: (bar: Bar, press: (id: string) => void) => void;
    copyLink: (url: string) => void;
    /** The phone's copy of what the page is for. Null: there is none to draw. */
    stored?: () => Promise<StoredNote | null>;
    edited?: () => void;
    /** Takes a picture of the page as it opened. */
    picture?: {
        /** What the screen's bar says now. */
        title: () => string;
        keep: (taken: Taken, title: string) => void;
        /**
         * Tells when the screen starts to go, and when it stays after all: the page is then still
         * in its place. Null: no picture as the person leaves.
         */
        leaving: ((heard: (goes: boolean) => void) => () => void) | null;
    };
}

export interface KeptState {
    owner: string | null;
    /** By when each was last in front. */
    screens: KeptScreen[];
    /** The screen in front, when it is one of these. */
    front: string | null;
    /** There is a web view. */
    alive: boolean;
    /** Goes up to build the web view anew. */
    life: number;
    /** Goes up each time the view is sent to another page. */
    visit: number;
    /** What the view was sent to; null: waiting. */
    shown: KeptScreen | null;
    /** The web app was already running when the view was sent there. Only timed. */
    warm: boolean;
    /** The page of `visit` shows. */
    ready: boolean;
    /** And what it was opened for is on it: the rows, the text. */
    drawn: boolean;
    /** The phone's copy is on it, over the page that loads. */
    stored: boolean;
    /** The page said that it could not fetch what it was opened for. */
    broken: boolean;
    failed: boolean;
    /** The page can be sent on. */
    listening: boolean;
    /** The web app cannot be sent from page to page. */
    unsupported: boolean;
    /** Its code is out of date: built anew before the next page. */
    stale: boolean;
}

const nothing = (life: number, visit: number): KeptState => ({
    owner: null,
    screens: [],
    front: null,
    alive: false,
    life,
    visit,
    shown: null,
    warm: false,
    ready: false,
    drawn: false,
    stored: false,
    broken: false,
    failed: false,
    listening: false,
    unsupported: false,
    stale: false,
});

/** Gives the view to the screen that is to have it. */
function settle(state: KeptState): KeptState {
    const holder = state.screens.filter((screen) => screen.owner === state.owner).at(-1) ?? null;
    let next = state;
    if (holder?.key !== state.shown?.key || holder?.path !== state.shown?.path) {
        const warm = next.alive && next.listening && !next.stale;
        next = {
            ...next,
            shown: holder,
            warm,
            visit: next.visit + 1,
            ready: false,
            drawn: false,
            stored: false,
            broken: false,
            failed: false,
        };
        if (next.stale)
            next = {
                ...next,
                stale: false,
                alive: holder !== null,
                listening: false,
                life: next.life + 1,
            };
    }
    if (holder && !next.alive && !next.failed && !next.unsupported) {
        next = { ...next, alive: true, listening: false, life: next.life + 1 };
    }
    return next;
}

export function createKeptView() {
    let state = nothing(0, 0);
    const listeners = new Set<() => void>();
    const handlers = new Map<string, KeptHandlers>();
    /** Screens whose page asked to be closed while they were not in front. */
    const again = new Set<string>();

    const change = (next: KeptState) => {
        if (next === state) return;
        state = next;
        listeners.forEach((listener) => listener());
    };
    const set = (part: Partial<KeptState>) => change(settle({ ...state, ...part }));

    return {
        state: () => state,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        /** Another person, team or language: nothing of the view before is used again. */
        own(owner: string) {
            if (owner === state.owner) return;
            const screens = state.screens.filter((screen) => screen.owner === owner);
            change(settle({ ...nothing(state.life + 1, state.visit + 1), owner, screens }));
        },
        /** Signed out: there is no view. */
        reset() {
            handlers.clear();
            again.clear();
            change(nothing(state.life + 1, state.visit + 1));
        },
        /** A screen came to the front. */
        want(screen: KeptScreen, its: KeptHandlers) {
            handlers.set(screen.key, its);
            const screens = [...state.screens.filter(({ key }) => key !== screen.key), screen];
            const closedMeanwhile = again.delete(screen.key) && state.shown?.key === screen.key;
            set({ screens, front: screen.key, ...(closedMeanwhile && { shown: null }) });
        },
        blur(key: string) {
            if (state.front === key) set({ front: null });
        },
        /** The screen is gone. */
        leave(key: string) {
            handlers.delete(key);
            again.delete(key);
            const screens = state.screens.filter((screen) => screen.key !== key);
            set({ screens, ...(state.front === key && { front: null }) });
        },
        /** Builds the view ahead of the first screen that needs it. */
        warm() {
            if (state.alive || state.unsupported || !state.owner) return;
            set({ alive: true, listening: false, life: state.life + 1 });
        },
        listening(life: number) {
            if (life === state.life) set({ listening: true });
        },
        /** True when this is news. */
        ready(visit: number) {
            if (visit !== state.visit || state.ready || !state.shown) return false;
            set({ ready: true });
            return true;
        },
        drawn(visit: number) {
            if (visit === state.visit && state.shown && !state.drawn) set({ drawn: true });
        },
        stored(visit: number) {
            if (visit === state.visit && state.shown && !state.stored) set({ stored: true });
        },
        broken(visit: number) {
            if (visit === state.visit && state.shown && !state.broken) set({ broken: true });
        },
        tooOld(life: number) {
            if (life === state.life) set({ unsupported: true, alive: false });
        },
        stale() {
            set({ stale: true });
        },
        /** The page did not load, or the system ended its process. */
        lost(how: "failed" | "ended", life: number) {
            if (life !== state.life || !state.alive) return;
            const gone = {
                alive: false,
                listening: false,
                ready: false,
                drawn: false,
                stored: false,
                broken: false,
            };
            if (how === "failed") set({ ...gone, failed: state.shown !== null });
            // Built anew at once when a screen has it, else when one asks.
            else set({ ...gone, visit: state.visit + 1 });
        },
        retry() {
            const nothingYet = { ready: false, drawn: false, stored: false, broken: false };
            set({ ...nothingYet, failed: false, visit: state.visit + 1 });
        },
        /** The page asked to be closed while another screen is in front: ask it again later. */
        closedAway(key: string) {
            again.add(key);
        },
        handlers: (key: string) => handlers.get(key),
    };
}

export const keptView = createKeptView();
export const useKeptView = () => useSyncExternalStore(keptView.subscribe, keptView.state);
