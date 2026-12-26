/**
 * The router's link with a preview, for the screens under test. The system's preview needs a
 * finger: what is in it is not drawn, and its address is kept to be looked at.
 */
import type { ReactNode } from "react";

type Props = { children?: ReactNode };

export const linked: string[] = [];

export const Link = Object.assign(
    ({ href, children }: Props & { href: string }) => {
        linked.push(href);
        return children;
    },
    {
        Trigger: ({ children }: Props) => children,
        Preview: () => null,
        /** The menu of a held row: it says the same as the row's actions for a screen reader. */
        Menu: () => null,
        MenuAction: () => null,
    }
);
