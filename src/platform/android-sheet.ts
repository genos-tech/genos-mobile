/**
 * What iOS asks with its own list of choices or its own field for a line of text. Android has
 * neither, so the app draws them: `components/android-sheet.tsx` shows what is asked here.
 */
export interface SheetItem {
    title: string;
    run: () => void;
    destructive?: boolean;
    disabled?: boolean;
    /** This one is what is set now. */
    checked?: boolean;
}

export type Asked =
    | { kind: "list"; title?: string; items: SheetItem[]; cancel: string }
    | {
          kind: "line";
          title: string;
          value: string;
          save: string;
          cancel: string;
          done: (text: string) => void;
      };

let asked: Asked | null = null;
const heard = new Set<() => void>();

export function ask(next: Asked | null): void {
    asked = next;
    heard.forEach((hear) => hear());
}

export const currentlyAsked = () => asked;

export function onAsked(hear: () => void): () => void {
    heard.add(hear);
    return () => void heard.delete(hear);
}
