/** The system's search field (`modules/genos-search-field`). */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

interface Native {
    capTextSize(): Promise<void>;
}

const native =
    Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosSearchField") : null;

/** Its words stop growing where the row would no longer hold them. */
export const capSearchText = (): void => void native?.capTextSize().catch(() => {});
