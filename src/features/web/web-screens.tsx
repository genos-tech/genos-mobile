/**
 * The screens that few people need on a phone. Genos shows the pages of the web app for them; each
 * page says its own title and actions, which `GenosPage` puts in the screen's bar.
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
            <GenosPage page={page} title="" modal />
        </>
    );
}

export function DashboardScreen() {
    return <GenosPage page={dashboardPage} title="" />;
}

function useProjectPage(page: (projectId: number, reader: Reader) => string) {
    const { id } = useLocalSearchParams<{ id: string }>();
    return useCallback((reader: Reader) => page(Number(id), reader), [page, id]);
}

export function BoardScreen() {
    const t = useMessages();
    const page = useProjectPage(boardPage);
    return <GenosPage page={page} title={t.tasks.board} />;
}

export function ManageProjectScreen() {
    const page = useProjectPage(projectPage);
    return <GenosPage page={page} title="" />;
}
