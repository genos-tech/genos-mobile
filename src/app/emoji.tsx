import { useLocalSearchParams } from "expo-router";

import { PickerScreen } from "@/features/emoji/picker-screen";

export default function Emoji() {
    const { plain } = useLocalSearchParams<{ plain?: string }>();
    return <PickerScreen plain={plain === "1"} />;
}
