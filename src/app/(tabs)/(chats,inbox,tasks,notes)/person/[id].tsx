import { useLocalSearchParams } from "expo-router";

import { PersonScreen } from "@/features/safety/person-screen";

export default function Person() {
    const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
    return <PersonScreen userId={id} name={name ?? ""} />;
}
