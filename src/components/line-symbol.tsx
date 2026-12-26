/** A symbol in a line of text. It is as tall as the text, also when the person made that larger. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";

import { useIconScale } from "@/theme";

export function LineSymbol({ size, ...symbol }: SymbolViewProps & { size: number }) {
    return <SymbolView size={size * useIconScale()} {...symbol} />;
}
