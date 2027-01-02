/** The headset in a chat's bar: starts a huddle or joins the one that runs. Not in one's own. */
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Press } from "@/components/press";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, MIN_TOUCH, radius } from "@/theme";
import { format } from "@shared/format";

import { useCall, useLiveHuddle } from "./huddle";
import { goToHuddle } from "./open-huddle";

/** Whether this phone is in this chat's call. The mark that goes with every screen leads there. */
export function useInThisCall(channelId: string): boolean {
    const call = useCall();
    return call?.channelId === channelId && call.phase !== "moved";
}

export function HuddleButton({ channelId }: { channelId: string }) {
    const t = useMessages().huddle;
    const live = useLiveHuddle(channelId);
    const count = live?.participants.length ?? 0;
    const open = () => goToHuddle(channelId, { join: count > 0 });
    useTestPress("huddle-open", open);
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={count ? format(t.joinLabel, { count }) : t.start}
            onPress={open}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <View
                style={{
                    width: 34,
                    height: 34,
                    borderRadius: radius.full,
                    alignItems: "center",
                    justifyContent: "center",
                    // Filled while somebody is in it, so that it is not told by color alone.
                    backgroundColor: count ? colors.accent : undefined,
                }}
            >
                <SymbolView
                    name={icons.huddle}
                    tintColor={count ? colors.onAccent : colors.text}
                    size={20}
                />
            </View>
        </Press>
    );
}
