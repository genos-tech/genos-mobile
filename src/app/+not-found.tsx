import { Stack, useRouter } from "expo-router";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";

export default function NotFound() {
    const t = useMessages();
    const router = useRouter();
    return (
        <>
            <Stack.Screen options={{ title: t.notFound.title }} />
            <MessageView title={t.notFound.title} body={t.notFound.body}>
                <Button title={t.notFound.home} onPress={() => router.replace("/")} />
            </MessageView>
        </>
    );
}
