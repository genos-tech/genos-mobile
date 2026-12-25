import { act, screen } from "@testing-library/react-native";

interface Pan {
    enabled: boolean;
    onActivate: (event: { translationX: number }) => void;
    onUpdate: (event: { translationX: number }) => void;
    onDeactivate: (event: { velocityX: number }) => void;
}

/** Moves a finger over a row, in points: more than 0 is to the right. */
export async function swipe(row: number, ...path: number[]): Promise<void> {
    const pan = () => screen.getAllByTestId("swipe")[row]!.props.gesture as Pan;
    if (!pan().enabled) return;
    await act(async () => pan().onActivate({ translationX: path[0]! }));
    for (const translationX of path) await act(async () => pan().onUpdate({ translationX }));
    await act(async () => pan().onDeactivate({ velocityX: 0 }));
}
