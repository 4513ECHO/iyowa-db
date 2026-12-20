export type Lang = "ja" | "en";

export const LANGS: Lang[] = ["ja", "en"];

export const messages = {
  ja: {
    description: "いよわの曲・アルバム・歌手のデータベースをブラウザでSQL検索できます。",
    intro: "いよわの曲・アルバム・歌手のデータをSQLで検索できます。",
    loading: "読み込み中…",
    switchLabel: "英語に切り替え",
    editorHeading: "SQLエディタ",
    run: "実行",
    download: "CSVダウンロード",
    reset: "DBリセット",
    shortcut: "Ctrl / Cmd + Enter で実行",
    samplesHeading: "サンプルクエリ",
    tablesHeading: "テーブル",
    tablesHint: "行をタップでカラム表示、テーブル名・カラム名をタップでコピーできます。",
    historyHeading: "履歴",
    clear: "クリア",
    footerBefore:
      "エンジンは sql.js（SQLite）です。DuckDB とは方言が異なります（ENUM は CHECK 制約、DATE は文字列、BOOLEAN は 1 / 0）。",
    footerAfter: "はリンク先URLと表示テキストのJSONを返し、結果ではリンクとして表示されます。",
    sampleAllSongs: "全曲一覧",
    sampleSongsBySinger: "歌手別曲数",
    sampleLatestSongs: "最新の曲",
    sampleSongLinks: "曲リンク（to_url）",
    sampleAlbumTracks: "アルバム収録曲",
    sampleSongsByYear: "年別曲数",
    sampleInstrumentals: "インスト曲",
    showingRows: "{total} 行中 {shown} 行を表示しています。",
    rowCount: "{count} 行",
    copied: "{text} をコピーしました",
    copyFailed: "コピーできませんでした",
    historyEmpty: "まだありません。",
    noResults: "結果はありません（0行）。",
    statsSongs: "曲",
    statsAlbums: "アルバム",
    statsSingers: "歌手",
    dbReset: "DBをリセットしました",
    initFailed: "初期化に失敗しました: {message}",
  },
  en: {
    description: "Search the iyowa song, album, and singer database with SQL in your browser.",
    intro: "Search iyowa song, album, and singer data with SQL.",
    loading: "Loading…",
    switchLabel: "Switch to Japanese",
    editorHeading: "SQL editor",
    run: "Run",
    download: "Download CSV",
    reset: "Reset DB",
    shortcut: "Press Ctrl / Cmd + Enter to run",
    samplesHeading: "Sample queries",
    tablesHeading: "Tables",
    tablesHint: "Tap a row to show its columns. Tap a table or column name to copy it.",
    historyHeading: "History",
    clear: "Clear",
    footerBefore:
      "The engine is sql.js (SQLite), whose dialect differs from DuckDB (ENUM becomes a CHECK constraint, DATE is text, and BOOLEAN is 1 / 0). ",
    footerAfter: " returns JSON with a URL and display text, shown as a link in the results.",
    sampleAllSongs: "All songs",
    sampleSongsBySinger: "Songs by singer",
    sampleLatestSongs: "Latest songs",
    sampleSongLinks: "Song links (to_url)",
    sampleAlbumTracks: "Album tracks",
    sampleSongsByYear: "Songs by year",
    sampleInstrumentals: "Instrumentals",
    showingRows: "Showing {shown} of {total} rows.",
    rowCount: "{count} rows",
    copied: "Copied {text}",
    copyFailed: "Could not copy",
    historyEmpty: "Nothing yet.",
    noResults: "No results (0 rows).",
    statsSongs: "Songs",
    statsAlbums: "Albums",
    statsSingers: "Singers",
    dbReset: "Database reset",
    initFailed: "Initialization failed: {message}",
  },
} as const;

export type MessageKey = keyof (typeof messages)["ja"];

export function currentLang(): Lang {
  return document.documentElement.lang === "en" ? "en" : "ja";
}

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  let text: string = messages[currentLang()][key];
  for (const [name, value] of Object.entries(values)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}
