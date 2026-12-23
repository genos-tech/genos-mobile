import type { Messages } from "./types";

export const ja: Messages = {
    tabs: {
        chats: "チャット",
        inbox: "受信箱",
        tasks: "タスク",
        notes: "ノート",
    },
    capture: {
        open: "クイックメモ",
        title: "クイックメモ",
        close: "閉じる",
        placeholder: "何を書き留めますか？",
        line: "書き留める…",
    },
    languageCode: "ja",
    back: "戻る",
    loading: "読み込み中",
    time: {
        yesterday: "昨日",
    },
    chats: {
        filters: {
            all: "すべて",
            unread: "未読",
            direct: "DM",
            groups: "グループ",
            projects: "プロジェクト",
        },
        offline: "オフライン。{time}時点のチャット",
        empty: "チャットはまだありません",
        noneInFilter: "該当するチャットはありません",
        failed: {
            title: "チャットを読み込めませんでした",
            body: "Genosから応答がありません。メッセージは失われていません。",
        },
        row: {
            you: "あなた",
            self: "{name}（あなた）",
            unnamed: "チャット",
            said: "{name}: {text}",
            unread: "未読{count}件",
            mentioned: "あなたへのメンションがあります",
            refs: { note: "ノート", chat: "チャット", project: "プロジェクト" },
            images: "{count, plural, one {写真} other {写真#枚}}",
            media: {
                image: "写真",
                gif: "GIF",
                video: "動画",
                audio: "音声",
                file: "ファイル",
                table: "表",
                diagram: "図",
            },
        },
    },
    ask: {
        open: "Genosに質問",
    },
    signIn: {
        title: "Genos にサインイン",
        email: "メールアドレス",
        password: "パスワード",
        showPassword: "パスワードを表示",
        hidePassword: "パスワードを隠す",
        submit: "サインイン",
        forgot: "パスワードをお忘れですか？",
        or: "または",
        google: "Google でサインイン",
        github: "GitHub でサインイン",
        newHere: "Genos は初めてですか？",
        create: "アカウントを作成",
        opensBrowser: "ブラウザで genosai.dev を開きます",
        ended: "セッションが終了しました。もう一度サインインしてください。",
        unconfirmed:
            "サインアウトし、このスマートフォンからデータを削除しました。Genos に接続できなかったため、サーバー側のセッションはまだ終了していません。アプリが自動で再試行します。",
        tryNow: "今すぐ試す",
        test: "テストセッションを使う",
    },
    signInProblem: {
        noEmail: "メールアドレスを入力してください。",
        noPassword: "パスワードを入力してください。",
        credentials:
            "メールアドレスとパスワードが一致しません。Google または GitHub で Genos を使っている場合は、下のボタンからサインインしてください。",
        emailNotVerified:
            "メールアドレスがまだ確認されていません。Genos からのメールのリンクを開いてから、サインインしてください。",
        humanCheck:
            "人間であることの確認ができませんでした。確認を完了して、もう一度お試しください。",
        wrongCode: "コードが正しくありません。確認して、もう一度お試しください。",
        expired: "サインインの有効期限が切れました。もう一度パスワードを入力してください。",
        tooManyTries: "試行回数が多すぎます。しばらくしてからお試しください。",
        tooManyTriesFor:
            "試行回数が多すぎます。{minutes, plural, one {#分後} other {#分後}}にもう一度お試しください。",
        twoStepNeeded:
            "このアカウントは2段階認証を使っています。メールアドレス、パスワード、コードでサインインしてください。",
        suspended:
            "このアカウントは停止されているため、サインインできません。チームの管理者にお問い合わせください。",
        notFinished:
            "ブラウザでのサインインが完了しませんでした。もう一度試すか、別の方法でサインインしてください。",
        offline: "Genos に接続できません。接続を確認して、もう一度お試しください。",
        notReady:
            "アプリからのサインインはまだご利用いただけません。それまではブラウザで Genos をお使いください。",
        server: "現在 Genos に問題が発生しています。しばらくしてからお試しください。",
        device: "このスマートフォンにサインイン情報を保存できませんでした。再起動して、もう一度お試しください。",
    },
    twoStep: {
        title: "2段階認証",
        appBody: "認証アプリに表示されている6桁のコードを入力してください。",
        recoveryBody: "リカバリーコードを1つ入力してください。各コードは1回だけ使えます。",
        code: "認証コード",
        recoveryCode: "リカバリーコード",
        submit: "確認",
        useRecovery: "リカバリーコードを使う",
        useApp: "認証アプリを使う",
        noCode: "6桁のコードを入力してください。",
        noRecoveryCode: "リカバリーコード12文字をすべて入力してください。",
    },
    welcome: {
        title: "サインインしました",
        open: "Genos を開く",
        chooseTeam: "チームを選択",
        guest: "ゲスト",
        other: "別のアカウントを使う",
        loading: "チームを読み込んでいます",
        noTeam: "まだチームに参加していません。genosai.dev でチームを作成するか参加してから、もう一度確認してください。",
        openWebsite: "genosai.dev を開く",
        checkAgain: "もう一度確認",
    },
    account: {
        open: "アカウント",
        signedInAs: "{name} でサインイン中",
        signOut: "サインアウト",
        close: "閉じる",
    },
    placeholder: {
        title: "準備中",
        body: "この画面は今後追加されます。",
    },
    detail: {
        chat: "チャット",
        task: "タスク",
        note: "ノート",
        reference: "参照番号 {id}",
    },
    notFound: {
        title: "見つかりません",
        body: "このリンクに対応する画面はアプリにありません。",
        home: "チャットへ",
    },
    error: {
        title: "問題が発生しました",
        body: "この画面を表示できませんでした。",
        retry: "再試行",
    },
};
