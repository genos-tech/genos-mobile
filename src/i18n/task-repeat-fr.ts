import type { taskRepeatEn } from "./task-repeat-en";

export const taskRepeatFr: typeof taskRepeatEn = {
    name: "Répéter",
    howOften: "Fréquence",
    daily: "Chaque jour",
    weekdays: "Jours ouvrés",
    weekly: "Semaine",
    monthly: "Mois",
    onDays: "Ces jours-là",
    onDay: "Le jour",
    dayValue: "{day}",
    pauseSwitch: "Suspendre",
    createIt: "La créer",
    onThatDay: "Le jour même",
    daysBefore: "{count, plural, one {# jour avant} other {# jours avant}}",
    next: "Prochaine : {date}",
    nextThen: "puis {dates}",
    listComma: ", ",
    pickADay: "Choisissez au moins un jour",
    paused: "En pause",
    pausedHint: "Pas de prochaine tâche pendant la pause",
    pausedDetail: "La reprise part de la prochaine date",
    stop: "Arrêter la répétition",
    stopTitle: "Arrêter la répétition ?",
    stopBody: "Ses tâches restent.",
    stopAction: "Arrêter",
    ruleWeekdays: "Chaque jour ouvré",
    ruleWeekly: "Chaque semaine : {days}",
    ruleMonthly: "Chaque mois, le {day}",
    earlier: "Tâches précédentes",
    earlierOpen: "{count, plural, one {# encore ouverte} other {# encore ouvertes}}",
    notAvailable: "Les tâches répétées ne sont pas disponibles pour vous.",
    pausedTooMany:
        "En pause : 10 de ses tâches sont ouvertes. Fermez-en quelques-unes, puis reprenez.",
    pausedNoTasks: "En pause : toutes ses tâches ont été supprimées ou déplacées.",
    pausedNoOwner: "En pause : la personne qui l’a réglée a quitté le projet.",
    pausedUnavailable:
        "En pause : les tâches répétées ne sont pas disponibles. Elle est conservée.",
    notOnProject: "Seules les personnes de ce projet peuvent le faire.",
    tooMany:
        "Ce projet a déjà 20 répétitions actives. Mettez-en une en pause ou arrêtez-en une d’abord.",
    archived: "Ce projet est archivé.",
    gone: "Cette tâche ne se répète plus.",
    noAccess: "Vous ne pouvez pas modifier cette tâche.",
    offline: "Vous êtes hors ligne. Rien n’a été modifié",
    failed: "Non enregistré. Genos n’a pas répondu",
    /** The lines of the Inbox about a repeat that stopped or lost its person. */
    notice: {
        pausedTitle: "Une tâche répétée a été mise en pause",
        noAssigneeTitle: "Une tâche répétée n’a pas de responsable",
        tooManyOpen:
            "« {title} » a 10 tâches ouvertes, donc aucune nouvelle n’a été créée. Fermez-en quelques-unes, puis reprenez.",
        noTasks:
            "Toutes les tâches de « {title} » ont été supprimées ou déplacées : il n’y a rien à copier.",
        unavailable:
            "« {title} » est conservée. Les tâches répétées ne sont pas disponibles pour le moment.",
        noAssignee:
            "La personne responsable de « {title} » est partie. Les nouvelles tâches n’ont pas de responsable tant que vous n’en choisissez pas.",
    },
};
