/**
 * One symbol for each meaning, the same in every place of the app and the same picture as on the
 * web. A symbol that is used once and says nothing else stays where it is used.
 */
export const icons = {
    /** Tasks and projects: the web's clipboard. */
    task: "list.bullet.clipboard",
    taskFilled: "list.bullet.clipboard.fill",
    dashboard: "square.grid.2x2",
    /** "Mark as done". The empty circle is only the status Open. */
    done: "checkmark.circle",
    doneFilled: "checkmark.circle.fill",
    /** A call (a huddle in the code): the web's phone. */
    huddle: "phone",
    /** One's own screen in a call: FaceTime's sign for it. */
    shareScreen: "rectangle.inset.filled.and.person.filled",
} as const;
