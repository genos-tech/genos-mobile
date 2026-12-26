/** Sign in with Apple for a person who has no account yet: the terms, then the account. */
import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { Notice } from "@/components/notice";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { openWebsite } from "@/platform/browser";
import { markScreenOpened } from "@/platform/simulator-check";
import { spacing } from "@/theme";
import { format } from "@shared/format";

import { type Signup, useFlow } from "./flow";
import { problemText } from "./problem";
import { createAppleAccount } from "./sign-in";

/** The web's rule for the first workspace's name (`firstWorkspace.ts` in genos-frontend). */
const NAME_PART_MAX = 40;

function workspaceName(name: string, template: string): string {
    const part = Array.from(name.replace(/\s+/g, " ").trim()).slice(0, NAME_PART_MAX).join("");
    // Without a name the server picks one. An address must not become a team's name.
    return part && !part.includes("@") ? format(template, { name: part.trim() }) : "";
}

// Apple's own forwarding addresses: the second domain is for new ones from late 2026
// (https://developer.apple.com/news/?id=1ptvdtcm). `@icloud.com` is a person's own address.
const RELAY_DOMAINS = ["@privaterelay.appleid.com", "@private.icloud.com"];
const isHidden = (email: string) => RELAY_DOMAINS.some((domain) => email.endsWith(domain));

export function AppleAccount({ signup, onBack }: { signup: Signup; onBack: () => void }) {
    const messages = useMessages();
    const t = messages.appleAccount;
    const { refused } = useFlow();
    const [creating, setCreating] = useState(false);

    const create = async () => {
        setCreating(true);
        await createAppleAccount(workspaceName(signup.name, t.workspace));
        setCreating(false);
    };

    return (
        <FormScreen onLayout={() => markScreenOpened("apple-account")}>
            <ThemedText
                variant="largeTitle"
                accessibilityRole="header"
                style={{ fontWeight: "700" }}
            >
                {t.title}
            </ThemedText>
            {signup.email ? (
                <View accessible style={{ gap: spacing.xs }}>
                    <ThemedText variant="secondary">{t.email}</ThemedText>
                    <ThemedText>{signup.email}</ThemedText>
                    {isHidden(signup.email) ? (
                        <ThemedText variant="footnote">{t.hidden}</ThemedText>
                    ) : null}
                </View>
            ) : null}
            <View>
                <ThemedText variant="secondary">{t.agree}</ThemedText>
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        columnGap: spacing.md,
                        // A link's own space, taken back: its words start under the sentence.
                        marginHorizontal: -spacing.sm,
                    }}
                >
                    {(["terms", "privacy"] as const).map((page) => (
                        <Button
                            key={page}
                            variant="link"
                            title={t[page]}
                            accessibilityRole="link"
                            accessibilityHint={messages.signIn.opensBrowser}
                            onPress={() => void openWebsite(`/${page}`)}
                        />
                    ))}
                </View>
            </View>
            {refused ? <Notice kind="error" text={problemText(messages, refused)} /> : null}
            <Button
                variant="primary"
                title={t.create}
                busy={creating}
                onPress={() => void create()}
            />
            <Button variant="link" title={t.back} disabled={creating} onPress={onBack} />
        </FormScreen>
    );
}
