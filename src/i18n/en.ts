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
    /** The language's own code, for the few parts that are not ours. */
    languageCode: "en",
    back: "Back",
    ask: {
        open: "Ask Genos",
    },
    signIn: {
        title: "Sign in to Genos",
        email: "Email",
        password: "Password",
        showPassword: "Show password",
        hidePassword: "Hide password",
        submit: "Sign in",
        forgot: "Forgot password?",
        or: "or",
        google: "Continue with Google",
        github: "Continue with GitHub",
        newHere: "New to Genos?",
        create: "Create an account",
        opensBrowser: "Opens genosai.dev in the browser",
        ended: "Your session has ended. Sign in again.",
        unconfirmed:
            "You are signed out, and your data is gone from this phone. The session on our server is still open, because Genos could not be reached. The app keeps trying to close it.",
        tryNow: "Try now",
        test: "Use a test session",
    },
    signInProblem: {
        noEmail: "Enter your email.",
        noPassword: "Enter your password.",
        credentials:
            "That email and password do not match. If you use Google or GitHub for Genos, continue with it below.",
        emailNotVerified:
            "Your email is not verified yet. Open the link in the email from Genos, then sign in.",
        humanCheck: "The human check did not pass. Complete it and try again.",
        wrongCode: "That code is not right. Check it and try again.",
        expired: "That sign-in expired. Enter your password again.",
        tooManyTries: "Too many tries. Wait a while and try again.",
        tooManyTriesFor:
            "Too many tries. Try again in {minutes, plural, one {# minute} other {# minutes}}.",
        twoStepNeeded:
            "This account uses two-step verification. Sign in with your email, password and code.",
        suspended:
            "This account is suspended, so it cannot sign in. Ask the person who runs your team.",
        notFinished:
            "The sign-in in the browser did not finish. Try again, or sign in another way.",
        offline: "Genos cannot be reached. Check your connection and try again.",
        notReady:
            "Signing in from the app is not available yet. Until then, use Genos in the browser.",
        server: "Genos has a problem right now. Try again in a moment.",
        device: "This phone could not save the sign-in. Restart it and try again.",
    },
    twoStep: {
        title: "Two-step verification",
        appBody: "Enter the 6-digit code from your authenticator app.",
        recoveryBody: "Enter one of your recovery codes. Each one works once.",
        code: "Authentication code",
        recoveryCode: "Recovery code",
        submit: "Verify",
        useRecovery: "Use a recovery code",
        useApp: "Use the authenticator app",
        noCode: "Enter the 6-digit code.",
        noRecoveryCode: "Enter the whole recovery code, 12 characters.",
    },
    welcome: {
        title: "You are signed in",
        open: "Open Genos",
        chooseTeam: "Choose a team",
        guest: "Guest",
        other: "Use another account",
        loading: "Loading your teams",
        noTeam: "You are not in a team yet. Create or join one on genosai.dev, then check again.",
        openWebsite: "Open genosai.dev",
        checkAgain: "Check again",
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
