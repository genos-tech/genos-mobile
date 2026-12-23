/**
 * The four tabs, in the web app's order. This list and the route folders named in `group` are the
 * only places that name the tabs.
 */
export const TABS = [
    { group: "(inbox)", name: "inbox", sf: "tray", sfSelected: "tray.fill", md: "inbox" },
    {
        group: "(chats)",
        name: "chats",
        sf: "bubble.left.and.bubble.right",
        sfSelected: "bubble.left.and.bubble.right.fill",
        md: "chat",
    },
    {
        group: "(tasks)",
        name: "tasks",
        sf: "list.bullet.rectangle",
        sfSelected: "list.bullet.rectangle.fill",
        md: "checklist",
    },
    {
        group: "(notes)",
        name: "notes",
        sf: "note.text",
        sfSelected: "note.text",
        md: "description",
    },
] as const;
