import { HuddleSettingsScreen } from "@/features/huddle/settings-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("huddle-settings");

export default function HuddleSettings() {
    return <HuddleSettingsScreen onReady={onReady} />;
}
