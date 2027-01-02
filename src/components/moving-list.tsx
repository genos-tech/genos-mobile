/**
 * A list whose rows are swiped, and where the others close the gap of one that leaves. Rows that
 * move for another reason, such as a search or news from the server, are at their place at once.
 */
import type { Ref } from "react";
import type { FlatList, FlatListProps } from "react-native";
import Animated, {
    Easing,
    type ILayoutAnimationBuilder,
    type LayoutAnimationsValues,
    makeMutable,
    ReduceMotion,
    withTiming,
} from "react-native-reanimated";

import { useListMoves } from "@/features/navigation/list-moving";
import { motion } from "@/theme";

import { closeSwiped } from "./swipe";

/** The server's answer comes later and must not move the rows again. */
const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
const LEAVES_MS = 600;
const leaving = makeMutable(false);
let timer: ReturnType<typeof setTimeout> | undefined;

/** Call it right before a row leaves its list, or comes back, because of what the person did. */
export function rowLeaves(): void {
    leaving.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => leaving.set(false), LEAVES_MS);
}

function closeGap(values: LayoutAnimationsValues) {
    "worklet";
    const moves = leaving.get();
    const at = {
        originX: values.targetOriginX,
        originY: values.targetOriginY,
        width: values.targetWidth,
        height: values.targetHeight,
    };
    return {
        initialValues: moves ? { ...at, originY: values.currentOriginY } : at,
        animations: {
            originY: withTiming(at.originY, {
                duration: moves ? motion.move : 0,
                easing: easeOut,
                reduceMotion: ReduceMotion.System,
            }),
        },
    };
}

export function MovingList<Item>(props: FlatListProps<Item> & { ref?: Ref<FlatList<Item>> }) {
    const moves = useListMoves({
        ...props,
        onScrollBeginDrag: (event) => (props.onScrollBeginDrag ?? closeSwiped)(event),
    });
    return (
        <Animated.FlatList<Item>
            // As often as any other list; it is set to every frame otherwise.
            scrollEventThrottle={50}
            {...(props as object as FlatListProps<Item> & { CellRendererComponent?: never })}
            {...moves}
            itemLayoutAnimation={closeGap as unknown as ILayoutAnimationBuilder}
        />
    );
}
