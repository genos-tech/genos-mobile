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
        title: "Genos",
        notYet: "このバージョンではまだサインインできません。",
        ended: "サインアウトしました。このバージョンではまだサインインできません。",
        test: "テストセッションを使う",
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
