/**
 * This phone's screen in a call (`modules/genos-screen`). Only iOS can start it, in a window of its
 * own, and it can also be started and stopped outside the app: so the app hears of it here.
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

interface Native {
    addListener(name: "onChange", heard: (now: { shared: boolean }) => void): { remove(): void };
    isBuilt(): boolean;
    choose(noCall: string): Promise<void>;
    stop(noCall: boolean): Promise<void>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosScreen") : null;
const built = native?.isBuilt() === true ? native : null;

export const phoneScreen = {
    /** This build has the extension for it. */
    built: built !== null,
    onChange: (heard: (shared: boolean) => void) =>
        built?.addListener("onChange", ({ shared }) => heard(shared)),
    /** iOS asks. `noCall`: what it says when it is started while no call is open. */
    choose: async (noCall: string) => built?.choose(noCall),
    /** `noCall`: iOS says that one has to be open. */
    stop: async (noCall = false) => built?.stop(noCall),
};
