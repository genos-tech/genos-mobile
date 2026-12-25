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

/**
 * Follows an answer while it arrives, until its question is at the top: then the text grows below
 * and nothing moves under the eyes. A touch ends it, and the next question begins it again.
 */
export function useFollow(
    /** Another one means that something new is to be seen at the end. */
    newest: string
) {
    const list = useRef<ComponentRef<typeof ScrollView>>(null);
    const still = useReducedMotion();
    const now = useRef({
        on: true,
        /** The next move is one the person made happen, so it is shown as a move. */
        glide: false,
        newest,
        y: 0,
        view: 0,
        content: 0,
        question: 0,
    });
    useLayoutEffect(() => {
        const place = now.current;
        if (place.newest === newest) return;
        place.newest = newest;
        place.on = true;
        place.glide = !still;
    }, [newest, still]);

    const go = () => {
        const place = now.current;
        if (!place.on || !place.view) return;
        const end = Math.max(0, place.content - place.view);
        const to = Math.min(end, Math.max(0, place.question - spacing.sm));
        if (Math.abs(to - place.y) < 1) return;
        list.current?.scrollTo({ y: to, animated: place.glide });
        place.y = to;
        place.glide = false;
    };
    return {
        list,
        onSize({ height }: Size) {
            now.current.view = height;
            go();
        },
        onContent(_: number, height: number) {
            now.current.content = height;
            go();
        },
        /** Of the last question, in the content of the list. */
        onLast({ nativeEvent }: LayoutChangeEvent) {
            now.current.question = nativeEvent.layout.y;
            go();
        },
        onScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
            now.current.y = nativeEvent.contentOffset.y;
        },
        onTouch() {
            now.current.on = false;
        },
    };
}
