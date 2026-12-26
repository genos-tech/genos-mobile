/** Apple's own sheet and button. */
import * as Apple from "expo-apple-authentication";
import { useColorScheme, useWindowDimensions, View } from "react-native";

import { MIN_TOUCH } from "@/theme";

export const canSignInWithApple = () => Apple.isAvailableAsync().catch(() => false);

export interface AppleSheetAnswer {
    identityToken: string;
    authorizationCode: string;
    /** Told the first time only. */
    name: string;
}

/** Null when the person closed the sheet. Rejects when Apple could not finish. */
export async function appleSheet(nonce: string): Promise<AppleSheetAnswer | null> {
    let answer: Apple.AppleAuthenticationCredential;
    try {
        answer = await Apple.signInAsync({
            requestedScopes: [
                Apple.AppleAuthenticationScope.FULL_NAME,
                Apple.AppleAuthenticationScope.EMAIL,
            ],
            nonce,
        });
    } catch (error) {
        if ((error as { code?: string }).code === "ERR_REQUEST_CANCELED") return null;
        throw error;
    }
    const { identityToken, authorizationCode, fullName } = answer;
    if (!identityToken || !authorizationCode) throw new Error("incomplete");
    const name = fullName ? Apple.formatFullName(fullName).trim() : "";
    return { identityToken, authorizationCode, name };
}

/** Larger than this the button would fill the screen. */
const TALLEST = 80;

/**
 * Apple's button: Apple draws it and words it. Black on a light screen and white on a dark one,
 * and as tall as our own buttons at the person's text size.
 */
export function AppleButton({ disabled, onPress }: { disabled: boolean; onPress: () => void }) {
    const dark = useColorScheme() === "dark";
    const { fontScale } = useWindowDimensions();
    const height = Math.min(Math.round(MIN_TOUCH * Math.max(1, fontScale)), TALLEST);
    return (
        // The native button has no disabled state of its own.
        <View pointerEvents={disabled ? "none" : "auto"} style={{ opacity: disabled ? 0.4 : 1 }}>
            <Apple.AppleAuthenticationButton
                testID="apple-sign-in"
                buttonType={Apple.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={
                    dark
                        ? Apple.AppleAuthenticationButtonStyle.WHITE
                        : Apple.AppleAuthenticationButtonStyle.WHITE_OUTLINE
                }
                cornerRadius={height / 2}
                style={{ height }}
                onPress={onPress}
            />
        </View>
    );
}
