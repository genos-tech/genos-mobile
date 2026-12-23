/**
 * PLACEHOLDER tabs until the phone design is decided. This list and the route folders named in
 * `group` are the only places that name the tabs.
 */
export const TABS = [
    { group: "(chats)", name: "chats", sf: "bubble.left.and.bubble.right", md: "chat" },
    { group: "(inbox)", name: "inbox", sf: "tray", md: "inbox" },
    { group: "(tasks)", name: "tasks", sf: "checklist", md: "checklist" },
    { group: "(notes)", name: "notes", sf: "note.text", md: "description" },
] as const;
