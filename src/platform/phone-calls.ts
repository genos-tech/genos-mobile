/**
 * Calls on iOS's own call screen (`modules/genos-push/ios/RingHost.swift`). The native part shows a
 * call and follows it while it rings, also with the app closed. The app only joins what was answered.
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export interface PhoneCall {
    id: string;
    /** `answered`: iOS says "connecting" until `joined`. */
    stage: "rings" | "answered" | "connected";
    /** The microphone, as the call screen shows it. */
    muted: boolean;
    /** Grows when it is turned on or off there. */
    presses: number;
    huddle: string;
    channel: string;
    /** Who calls. */
    name: string;
    /** The chat's name. Empty in a direct message. */
    chat: string;
}

export interface PhoneState {
    call?: PhoneCall;
    /** iOS lets the call be heard. Before that nothing may play or record. */
    sound: boolean;
    /** The huddle that was declined there last. */
    declined?: string;
}

interface Native {
    addListener(name: "onChange", heard: (state: PhoneState) => void): { remove(): void };
    isBuilt(): boolean;
    state(): Promise<PhoneState>;
    set(settings: { server: string; someone: string }): Promise<void>;
    token(): Promise<string | null>;
    joined(id: string): Promise<void>;
    left(id: string, failed: boolean): Promise<void>;
    mute(id: string, muted: boolean): Promise<void>;
    forget(): Promise<void>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosRing") : null;
const built = native?.isBuilt() === true ? native : null;

export const phoneCalls = {
    /** This phone can show a call that way. */
    built: built !== null,
    state: async (): Promise<PhoneState> => (await built?.state()) ?? { sound: false },
    onChange: (heard: (state: PhoneState) => void) => built?.addListener("onChange", heard),
    /** From now on it rings here, until the sign-out. Apple's address for that, for the server. */
    async offer(server: string, someone: string): Promise<string> {
        await built?.set({ server, someone });
        return (await built?.token()) ?? "";
    },
    joined: async (id: string) => built?.joined(id),
    left: async (id: string, failed: boolean) => built?.left(id, failed),
    mute: async (id: string, muted: boolean) => built?.mute(id, muted),
    forget: async () => built?.forget(),
};
