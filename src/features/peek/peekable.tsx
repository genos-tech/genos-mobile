/** A row that shows what it leads to while it is held, in the system's own preview. */
import { type Href, Link } from "expo-router";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { PeekContent } from "./peek-content";
import type { Peek } from "./peek";

/** Of the window's height. */
const HEIGHT = 0.55;
/** The system keeps its preview this far from each side of the window. */
const SIDE = 16;

/**
 * The link hands its own press to what it is given. It ends here, so that a tap on the row does
 * what the row says, and only the system's preview follows the link.
 */
function Hold({ fill, children }: { fill?: boolean; children: ReactNode }) {
    return (
        <View collapsable={false} style={fill ? { flex: 1 } : undefined}>
            {children}
        </View>
    );
}

export function Peekable({
    peek,
    path,
    fill,
    children,
}: {
    /** Null: the row leads nowhere that can be looked into. */
    peek: Peek | null;
    /** Where a tap on the preview goes. */
    path: string;
    /** The row takes what is left of its line. */
    fill?: boolean;
    children: ReactNode;
}) {
    const { width, height } = useWindowDimensions();
    if (!peek) return <Hold fill={fill}>{children}</Hold>;
    const size = { width: width - SIDE * 2, height: height * HEIGHT };
    return (
        <Link href={path as Href} asChild>
            <Link.Trigger>
                <Hold fill={fill}>{children}</Hold>
            </Link.Trigger>
            <Link.Preview style={size}>
                {/* The words need their width before the preview is up: they are not broken into
                    lines again when it gets its size, and long ones are cut at its edge. */}
                <View style={size}>
                    <PeekContent peek={peek} />
                </View>
            </Link.Preview>
        </Link>
    );
}
