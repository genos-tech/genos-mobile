/** Who can find a group or a project. */
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";

export function PrivacyCard({
    isPrivate,
    isHidden,
    fixed,
    busy,
    onChange,
}: {
    isPrivate: boolean;
    isHidden: boolean;
    /** It stays private. */
    fixed?: boolean;
    busy: boolean;
    onChange: (next: { isPrivate?: boolean; isHidden?: boolean }) => void;
}) {
    const words = useMessages().chatPage.manage;
    return (
        <Card>
            {fixed ? null : (
                <SwitchRow
                    first
                    title={words.private}
                    hint={words.privateHint}
                    value={isPrivate}
                    disabled={busy}
                    onChange={(on) => onChange({ isPrivate: on })}
                />
            )}
            <SwitchRow
                first={!!fixed}
                title={words.hidden}
                hint={isPrivate ? words.hiddenHint : words.hiddenNeedsPrivate}
                value={isHidden}
                disabled={busy || !isPrivate}
                onChange={(on) => onChange({ isHidden: on })}
            />
        </Card>
    );
}
