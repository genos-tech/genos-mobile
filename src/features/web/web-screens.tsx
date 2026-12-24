/**
 * The screens that few people need on a phone. Genos shows the pages of the web app for them. A
 * page that says its own title leaves the one of the bar empty.
 */
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";

import { useMessages } from "@/i18n";
import {
    boardPage,
    dashboardPage,
    projectPage,
    type Reader,
    settingsPage,
} from "@shared/web-address";

import { GenosPage } from "./genos-page";

export function SettingsScreen() {
    const t = useMessages();
    const router = useRouter();
    const { tab } = useLocalSearchParams<{ tab?: string }>();
    const page = useCallback((reader: Reader) => settingsPage(reader, tab), [tab]);
    return (
        <>
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.account.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <GenosPage page={page} modal />
        </>
    );
}

export function DashboardScreen() {
    return (
        <>
            <Stack.Screen options={{ title: "" }} />
            <GenosPage page={dashboardPage} />
        </>
    );
}

function useProjectPage(page: (projectId: number, reader: Reader) => string) {
    const { id } = useLocalSearchParams<{ id: string }>();
    return useCallback((reader: Reader) => page(Number(id), reader), [page, id]);
}

export function BoardScreen() {
    const t = useMessages();
    const page = useProjectPage(boardPage);
    return (
        <>
            <Stack.Screen options={{ title: t.tasks.board }} />
            <GenosPage page={page} />
        </>
    );
}

export function ManageProjectScreen() {
    const page = useProjectPage(projectPage);
    return (
        <>
            <Stack.Screen options={{ title: "" }} />
            <GenosPage page={page} />
        </>
    );
}
