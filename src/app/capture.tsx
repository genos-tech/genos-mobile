import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { CaptureScreen } from "@/features/capture/capture-screen";

export default function Capture() {
    // From the "+" of the To-Do list: a to-do, with the tag the list is narrowed to.
    const { kind, tag } = useLocalSearchParams<{ kind?: string; tag?: string }>();
    return (
        <>
            <SheetClose />
            <CaptureScreen
                forTodo={kind === "todo" ? { tagId: Number(tag) || null } : undefined}
            />
        </>
    );
}
