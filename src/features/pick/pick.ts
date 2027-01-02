/**
 * A choice of one from a list, in a sheet that comes up from below: each option is drawn as it is
 * drawn elsewhere, and the one that is set is ticked. What is asked stays here while the sheet is
 * open, because a route carries only words.
 */
import type { useRouter } from "expo-router";
import type { ReactNode } from "react";

export interface PickOption {
    key: string;
    /** What a screen reader says, and what a search looks through. */
    name: string;
    /** What is drawn for it, its name included. */
    shown: ReactNode;
    selected?: boolean;
    /**
     * The heading of its part, where the list has more than one. Options of one part follow each
     * other, and each part is a card of its own.
     */
    part?: string;
    /** Where several can be ticked: ticking it closes the sheet, for what has to be asked first. */
    leaves?: boolean;
}

export interface PickRequest {
    title: string;
    options: PickOption[];
    /** The words in the search field, for a list that can be long. */
    search?: string;
    /** The options are people: the search field is there however few they are. */
    people?: boolean;
    /** Said in place of the list when there is nothing to choose from. */
    none?: string;
    /** Several can be ticked: the sheet stays, and each tap is told, also one that unticks. */
    multiple?: boolean;
    onPick: (key: string) => void;
}

let request: PickRequest | null = null;

export function openPick(router: ReturnType<typeof useRouter>, next: PickRequest): void {
    request = next;
    router.push("/pick");
}

export const currentPick = (): PickRequest | null => request;
