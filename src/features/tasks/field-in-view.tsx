/**
 * A field inside the list of a task, such as the title of a new sub-task, stays in view while it is
 * written in. The list ends behind the keyboard and the field for comments, and the system knows
 * of neither when it scrolls to a field.
 */
import { createContext, type ReactNode, type RefObject, use, useEffect, useRef } from "react";
import { type FlatList, type HostInstance, Keyboard } from "react-native";

import { spacing } from "@/theme";

type Measured = Pick<HostInstance, "measureInWindow">;

const Shown = createContext<(field: Measured | null) => void>(() => {});

/** Brings the field into view. To be called when it gets the keyboard, or when it moved. */
export const useShowField = () => use(Shown);

/** Once the list has its new height, and again for a keyboard or a new row that came late. */
const LOOKS_MS = [60, 450];

export function FieldInView<Row>({
    list,
    content,
    covered,
    children,
}: {
    list: RefObject<FlatList<Row> | null>;
    /** What scrolls in the list. */
    content: RefObject<HostInstance | null>;
    /** The height at the end of the list that something stands over. */
    covered: number;
    children: ReactNode;
}) {
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
    const heard = useRef<{ remove: () => void } | null>(null);
    const over = useRef(covered);
    useEffect(() => {
        over.current = covered;
    }, [covered]);
    const stop = () => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        heard.current?.remove();
        heard.current = null;
    };
    useEffect(() => stop, []);

    const look = (field: Measured) => {
        const frame = list.current?.getNativeScrollRef() as Measured | null | undefined;
        const inner = content.current;
        if (!frame || !inner) return;
        frame.measureInWindow((_x, top, _w, height) =>
            inner.measureInWindow((_ix, start) =>
                field.measureInWindow((_fx, y, _fw, tall) => {
                    const below = y + tall + spacing.md - (top + height - over.current);
                    // The field may be gone by now, and is then nowhere.
                    if (!tall || below <= 0) return;
                    list.current?.scrollToOffset({ offset: top - start + below, animated: true });
                })
            )
        );
    };
    const show = (field: Measured | null) => {
        stop();
        if (!field) return;
        const looks = () => {
            timers.current.push(...LOOKS_MS.map((ms) => setTimeout(() => look(field), ms)));
        };
        looks();
        if (!Keyboard.isVisible()) {
            heard.current = Keyboard.addListener("keyboardDidShow", () => {
                stop();
                looks();
            });
        }
    };
    return <Shown value={show}>{children}</Shown>;
}
