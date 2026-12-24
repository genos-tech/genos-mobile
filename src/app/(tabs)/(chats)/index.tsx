import { Settings } from "react-native";

import { TabRoot } from "@/features/navigation/tab-root";
import { WebPartCheck } from "@/features/web-check/web-part-check";
import { markScreenOpened } from "@/platform/simulator-check";
import { source } from "@/platform/size";

export default function Chats() {
    return (
        <>
            <TabRoot
                onLayout={
                    // DIAGNOSIS
                    ((size: any) => {
                        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
                            Settings.set({
                                [`diag-${source.how}`]: `${size.width}x${size.height}`,
                            });
                        }
                        markScreenOpened("chats");
                    }) as any
                }
            />
            <WebPartCheck />
        </>
    );
}
