import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { TodoScreen } from "@/features/todos/todo-screen";

export default function Todo() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return (
        <>
            <SheetClose />
            <TodoScreen id={id} />
        </>
    );
}
