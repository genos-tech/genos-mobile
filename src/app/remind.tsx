import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { RemindScreen } from "@/features/flags/remind-screen";

export default function Remind() {
    const { messageId } = useLocalSearchParams<{ messageId: string }>();
    return (
        <>
            <SheetClose />
            <RemindScreen messageId={messageId} />
        </>
    );
}
