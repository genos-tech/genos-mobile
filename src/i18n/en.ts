/** English is the source. Every other language must have the same keys (the type checks it). */
export const en = {
    tabs: {
        chats: "Chats",
        inbox: "Inbox",
        tasks: "Tasks",
        notes: "Notes",
    },
    capture: {
        open: "Quick capture",
        title: "Quick capture",
        close: "Close",
        placeholder: "What do you want to remember?",
        line: "Write something down…",
    },
    back: "Back",
    loading: "Loading",
    time: {
        yesterday: "Yesterday",
    },
    chats: {
        filters: {
            all: "All",
            unread: "Unread",
            direct: "DMs",
            groups: "Groups",
            projects: "Projects",
        },
        offline: "Offline. Chats as of {time}",
        empty: "No chats yet",
        noneInFilter: "No chats here",
        failed: {
            title: "Couldn’t load your chats",
            body: "Genos didn’t answer. Your messages are safe.",
        },
        row: {
            you: "You",
            self: "{name} (you)",
            unnamed: "Chat",
            said: "{name}: {text}",
            unread: "{count} unread",
            mentioned: "Mentions you",
            refs: { note: "note", chat: "chat", project: "project" },
            images: "{count, plural, one {Photo} other {# photos}}",
            media: {
                image: "Photo",
                gif: "GIF",
                video: "Video",
                audio: "Audio",
                file: "File",
                table: "Table",
                diagram: "Diagram",
            },
        },
    },
    ask: {
        open: "Ask Genos",
    },
    signIn: {
        title: "Genos",
        notYet: "Signing in is not available in this version yet.",
        ended: "You were signed out. Signing in is not available in this version yet.",
        test: "Use a test session",
    },
    account: {
        open: "Account",
        signedInAs: "Signed in as {name}",
        signOut: "Sign out",
        close: "Close",
    },
    placeholder: {
        title: "Not built yet",
        body: "This screen comes in a later step.",
    },
    detail: {
        chat: "Chat",
        task: "Task",
        note: "Note",
        reference: "Reference {id}",
    },
    notFound: {
        title: "Not found",
        body: "This link does not lead to a screen in the app.",
        home: "Go to chats",
    },
    error: {
        title: "Something went wrong",
        body: "The screen could not be shown.",
        retry: "Try again",
    },
};
