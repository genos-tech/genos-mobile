import { useLocalSearchParams } from "expo-router";

import { FindScreen } from "@/features/find/find-screen";
import { isScope } from "@shared/find";

export default function Search() {
    const { scope } = useLocalSearchParams<{ scope?: string }>();
    return <FindScreen start={isScope(scope) ? scope : "all"} />;
}
