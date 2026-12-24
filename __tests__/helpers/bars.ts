import { screen } from "expo-router/testing-library";

type Drawn = { type?: string; props: Record<string, unknown>; children?: unknown } | string | null;

/** The system's bars at the top that are drawn now, by their title: true when clear. */
export function clearBars(): Record<string, boolean> {
    const found: Record<string, boolean> = {};
    const look = (drawn: unknown): void => {
        if (Array.isArray(drawn)) return drawn.forEach(look);
        const view = drawn as Drawn;
        if (!view || typeof view === "string") return;
        const { hidden, title, translucent } = view.props;
        if (view.type === "RNSScreenStackHeaderConfig" && !hidden)
            found[String(title)] = Boolean(translucent);
        look(view.children);
    };
    look(screen.toJSON());
    return found;
}
