/** What an owner or an editor does from the page of a chat. */
import { router, useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useRef } from "react";

import { rowLeaves } from "@/components/moving-list";
import { useDataState } from "@/features/data/data";
import { type Member, useManaging } from "@/features/people/use-managing";
import { useMessages } from "@/i18n";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";

import { askToDelete } from "./delete-group";

export function useManagingChat(id: string, name: string) {
    const words = useMessages().chatPage.manage;
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.chatAdmin : null;
    const manage = useManaging(
        admin && {
            setRole: (userId, role) => admin.setRole(id, userId, role),
            giveTo: (userId) => admin.giveTo(id, userId),
            archive: (on) => admin.archive(id, on),
        },
        words
    );

    const takeOut = (kind: number, member: Member) => {
        if (!admin) return;
        const who = {
            name: member.name,
            // One without a name of its own is called after its people.
            scope: kind === ChatKind.people ? words.conversation : name,
        };
        const go = () =>
            void manage.run(member.userId, member.name, words.takeOut.failed, () =>
                admin.takeOut({ id, kind }, member.userId, rowLeaves)
            );
        manage.ask(
            format(words.takeOut.title, who),
            format(words.takeOut.body, who),
            words.takeOut.open,
            go,
            true
        );
    };

    const page = useNavigation();
    const deleted = useRef(false);
    /** To the list, but not before the sheet is gone: whichever of the two is heard of last. */
    const toList = useCallback(() => {
        if (!deleted.current || !page.isFocused() || !router.canDismiss()) return;
        deleted.current = false;
        router.dismissAll();
    }, [page]);
    useFocusEffect(toList);
    const remove = () =>
        void askToDelete(id).then((chosen) => {
            if (chosen === "archive") manage.archive(true);
            if (chosen !== "deleted") return;
            deleted.current = true;
            toList();
        });

    return { ...manage, takeOut, remove };
}
