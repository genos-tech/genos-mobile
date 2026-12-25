import { act, screen } from "@testing-library/react-native";

interface Pan {
    enabled: boolean;
    onActivate: (event: { translationX: number }) => void;
    onUpdate: (event: { translationX: number }) => void;
    onDeactivate: (event: { velocityX: number; canceled: boolean }) => void;
}

/** As when the system takes the finger in the middle of it. */
export const CANCELED = Symbol("canceled");

/** Moves a finger over a row, in points: more than 0 is to the right. */
export async function swipe(row: number, ...moves: (number | typeof CANCELED)[]): Promise<void> {
    const pan = () => screen.getAllByTestId("swipe")[row]!.props.gesture as Pan;
    if (!pan().enabled) return;
    const canceled = moves.includes(CANCELED);
    const path = moves.filter((one) => one !== CANCELED);
    await act(async () => pan().onActivate({ translationX: path[0]! }));
    for (const translationX of path) await act(async () => pan().onUpdate({ translationX }));
    await act(async () => pan().onDeactivate({ velocityX: 0, canceled }));
}
