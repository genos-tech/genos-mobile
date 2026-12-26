import { type ComponentRef, useLayoutEffect, useRef } from "react";
import type {
    LayoutChangeEvent,
    NativeScrollEvent,
    NativeSyntheticEvent,
    ScrollView,
} from "react-native";

import { useReducedMotion } from "@/platform/reduced-motion";
import type { Size } from "@/platform/size";
import { spacing } from "@/theme";

/** So much of what was there before stays above something new in the same answer. */
const LEAD = 88;

/**
 * Follows an answer while it arrives, until its question is at the top: then the text grows below
 * and nothing moves under the eyes. A person who scrolls ends it, and the next question begins it
 * again.
 */
export function useFollow(
    /** The last question. */
    question: string | undefined,
    /** Another one means that something else is new at the end, such as what follows a no. */
    news: string
) {
    const list = useRef<ComponentRef<typeof ScrollView>>(null);
    const still = useReducedMotion();
    const now = useRef({
        on: true,
        /** The next move is one the person made happen, so it is shown as a move. */
        glide: false,
        question,
        news,
        /** Where the list is, and where it was last sent. */
        y: 0,
        to: 0,
        view: 0,
        content: 0,
        /** Of the last question, in the content of the list. */
        start: 0,
        /** The news begins here. Null: not laid out yet, or there is none. */
        newsAt: null as number | null,
        hasNews: false,
    });
    useLayoutEffect(() => {
        const place = now.current;
        const asked = place.question !== question;
        if (!asked && place.news === news) return;
        place.hasNews = !asked;
        place.newsAt = null;
        // An empty conversation starts at its top.
        if (!question) place.start = 0;
        place.question = question;
        place.news = news;
        place.on = true;
        place.glide = !still;
        place.to = place.y;
    }, [question, news, still]);

    const go = () => {
        const place = now.current;
        if (!place.on || !place.view) return;
        const end = Math.max(0, place.content - place.view);
        const top = place.hasNews
            ? (place.newsAt ?? place.content) - LEAD
            : place.start - spacing.sm;
        const to = Math.min(end, Math.max(0, top));
        if (Math.abs(to - place.to) < 1) return;
        list.current?.scrollTo({ y: to, animated: place.glide });
        place.to = to;
        place.glide = false;
    };
    return {
        list,
        onSize({ height }: Size) {
            now.current.view = height;
            go();
        },
        onContent(_: number, height: number) {
            const place = now.current;
            place.content = height;
            if (place.hasNews) place.newsAt ??= height;
            go();
        },
        onLast({ nativeEvent }: LayoutChangeEvent) {
            now.current.start = nativeEvent.layout.y;
            go();
        },
        onScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
            const place = now.current;
            const { y } = nativeEvent.contentOffset;
            // Away from where it was sent: a screen reader, the status bar or a keyboard did that.
            // At the end it only follows a content that became shorter.
            const away = Math.abs(y - place.to) > Math.abs(place.y - place.to) + 1;
            const atEnd = y >= place.content - place.view - 1;
            if (away && !atEnd) place.on = false;
            place.y = y;
        },
        onTouch() {
            now.current.on = false;
        },
    };
}
