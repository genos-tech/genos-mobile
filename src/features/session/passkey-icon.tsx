import { SymbolView } from "expo-symbols";

import { colors } from "@/theme";

/** The symbol iOS itself has for a passkey. */
export const PasskeyIcon = () => (
    <SymbolView name="person.badge.key" size={22} tintColor={colors.text} />
);
