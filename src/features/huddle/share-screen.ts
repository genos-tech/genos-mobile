/**
 * Showing this phone's screen in the call. iOS takes the pictures from the moment the person starts
 * it in its own window. The call has them until it is stopped here, in iOS, or the call ends.
 */
import { Alert } from "react-native";

import { showToast } from "@/features/safety/toast";
import { getMessages } from "@/i18n";
import { log } from "@/platform/log";
import { phoneScreen } from "@/platform/screen-share";
import type { HuddleCall } from "@shared/huddle-call";

import { openCall } from "./huddle";

type Phone = Pick<typeof phoneScreen, "onChange" | "choose" | "stop">;

export function createScreenShare({
    phone,
    call,
    noCall,
    onFailed,
}: {
    phone: Phone;
    call: () => Pick<HuddleCall<unknown>, "get" | "shareScreen"> | null;
    noCall: () => string;
    onFailed: (error: unknown) => void;
}) {
    async function changed(shared: boolean) {
        const mine = call();
        if (!shared) return void (await mine?.shareScreen(false).catch(() => {}));
        // From the Control Center it can be started at any time.
        if (mine?.get()?.phase !== "connected") return phone.stop(true);
        try {
            await mine.shareScreen(true);
        } catch (error) {
            await phone.stop();
            onFailed(error);
        }
    }
    return {
        listen: () => phone.onChange((shared) => void changed(shared)),
        start: () => phone.choose(noCall()),
        async stop() {
            await phone.stop();
            await call()?.shareScreen(false);
        },
    };
}

const onFailed = (error: unknown) => {
    log.warn("screen_share.failed", { name: (error as Error).name });
    showToast({ text: getMessages().huddle.share.failed, tone: "problem" });
};

export const screenShare = createScreenShare({
    phone: phoneScreen,
    call: openCall,
    noCall: () => getMessages().huddle.share.noCall,
    onFailed,
});
/** The person knows first what the others will see. Then iOS asks, and starts it. */
export function askToShareScreen(): void {
    const { share, preview } = getMessages().huddle;
    Alert.alert(share.askTitle, share.askText, [
        { text: preview.cancel, style: "cancel" },
        { text: share.go, onPress: () => void screenShare.start() },
    ]);
}
export const canShareScreen = phoneScreen.built;
if (canShareScreen) screenShare.listen();
