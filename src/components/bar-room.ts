import { useWindowDimensions } from "react-native";

/** One button on each side of a bar. The title stands in the middle, so it needs both alike. */
const BUTTONS = 152;

/**
 * How wide a title of our own may be. The system shortens its own title only; one that is drawn
 * here would run under the buttons.
 */
export const useBarRoom = (buttons = BUTTONS) => useWindowDimensions().width - buttons;
