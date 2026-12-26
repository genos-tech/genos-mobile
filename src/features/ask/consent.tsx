/**
 * The question before the person's first question goes to an AI. The server holds it back until
 * they say yes. It stays in the field either way.
 */
import { useEffect, useState } from "react";
import { Keyboard, View } from "react-native";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { openWebsite } from "@/platform/browser";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { colors, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import type { Ask } from "@shared/ask";

import { Card } from "./card";

export function Consent({ ask }: { ask: Ask }) {
    const t = useMessages().ask.consent;
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState<"failed" | "outdated" | null>(null);

    useEffect(() => {
        // The whole card is to be read, also on a small phone.
        Keyboard.dismiss();
        announce(`${t.title} ${t.body}`);
    }, [t]);

    const allow = async () => {
        setSaving(true);
        setProblem(null);
        try {
            await ask.allow();
        } catch (error) {
            log.error("ask.consent_failed", { name: (error as Error).name });
            // 409: the server asks a newer question than this app shows.
            setProblem(error instanceof ApiError && error.status === 409 ? "outdated" : "failed");
        }
        setSaving(false);
    };

    return (
        <Card title={t.title} body={t.body}>
            {problem ? (
                <ThemedText
                    variant="secondary"
                    accessibilityLiveRegion="polite"
                    style={{ color: colors.danger }}
                >
                    {t[problem]}
                </ThemedText>
            ) : null}
            <Button variant="primary" title={t.yes} busy={saving} onPress={() => void allow()} />
            <Button variant="link" title={t.no} disabled={saving} onPress={ask.notNow} />
            <View style={{ alignItems: "center", gap: spacing.xs }}>
                <Button
                    variant="link"
                    title={t.privacy}
                    accessibilityRole="link"
                    onPress={() => void openWebsite("/privacy")}
                />
                <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                    {t.later}
                </ThemedText>
            </View>
        </Card>
    );
}
