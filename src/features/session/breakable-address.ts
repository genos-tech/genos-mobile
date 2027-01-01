/**
 * An email address as it is drawn: with places before the "@" and each dot of the domain where a
 * line may break, so that large text does not cut it inside a word. For the eye only: what is
 * copied, sent or read aloud is the address itself, as the break points are characters.
 */
export function breakableAddress(address: string): string {
    const at = address.lastIndexOf("@");
    if (at < 0) return address;
    const domain = address.slice(at + 1).replace(/\./g, "\u200B.");
    return `${address.slice(0, at)}\u200B@${domain}`;
}
