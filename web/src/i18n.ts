export const LANGS = ["ja", "en"] as const;

export type Lang = (typeof LANGS)[number];

const ja = {
  title: "いよわ楽曲データベース",
  description: "いよわの曲・アルバム・歌い手のデータを、ブラウザ上でSQLを使って検索できます。",
  intro: "いよわの曲・アルバム・歌い手をSQLで検索できます。",
  loading: "読み込み中…",
  switchLabel: "言語",
  editorHeading: "SQLエディタ",
  run: "実行",
  download: "CSVダウンロード",
  reset: "データを元に戻す",
  shortcut: "Ctrl / Cmd + Enter で実行",
  samplesHeading: "サンプルクエリ",
  tablesHeading: "テーブル",
  tablesDescription:
    "SQLiteを使っています。DATE型の列には 'YYYY-MM-DD' 形式の文字列、ENUM型の列には文字列、BOOLEAN型の列には 1 か 0 が入ります。",
  typesHeading: "ENUM型の値",
  historyHeading: "履歴",
  clear: "クリア",
  functionsHeading: "関数",
  asAnchorDescription: "値をリンクにします。",
  sampleAllSongs: "全曲",
  sampleRemixes: "リミックス",
  sampleOriginals: "オリジナル曲",
  sampleVocaloidSongs: "ボカロ曲",
  sampleSongsBySinger: "歌い手ごとの曲数",
  sampleSongLinks: "曲のリンク",
  sampleAlbumTracks: "アルバム収録曲",
  sampleSongsByYear: "年ごとの曲数",
  sampleInstrumentals: "インスト曲",
  showingRows: "{total} 行中 {shown} 行を表示",
  rowCount: "{count} 行",
  copied: "{text} をコピーしました",
  copyFailed: "コピーできませんでした",
  historyEmpty: "まだありません。",
  noResults: "結果は 0 行です。",
  statsSongs: "曲",
  statsAlbums: "アルバム",
  statsSingers: "歌い手",
  dbReset: "データを元に戻しました",
  initFailed: "データベースを読み込めませんでした: {message}",
} as const;

export type MessageKey = keyof typeof ja;

const en: Record<MessageKey, string> = {
  title: "Iyowa Song Database",
  description: "Search the iyowa song, album, and singer database with SQL in your browser.",
  intro: "Search iyowa song, album, and singer data with SQL.",
  loading: "Loading…",
  switchLabel: "Language",
  editorHeading: "SQL editor",
  run: "Run",
  download: "Download CSV",
  reset: "Restore data",
  shortcut: "Press Ctrl / Cmd + Enter to run",
  samplesHeading: "Sample queries",
  tablesHeading: "Tables",
  tablesDescription:
    "This site uses SQLite. DATE columns hold 'YYYY-MM-DD' text, ENUM columns hold text, and BOOLEAN columns hold 1 or 0.",
  typesHeading: "ENUM values",
  historyHeading: "History",
  clear: "Clear",
  functionsHeading: "Functions",
  asAnchorDescription: "Turns a value into a link.",
  sampleAllSongs: "All songs",
  sampleRemixes: "Remixes",
  sampleOriginals: "Originals",
  sampleVocaloidSongs: "Vocaloid songs",
  sampleSongsBySinger: "Songs by singer",
  sampleSongLinks: "Song links",
  sampleAlbumTracks: "Album tracks",
  sampleSongsByYear: "Songs by year",
  sampleInstrumentals: "Instrumentals",
  showingRows: "Showing {shown} of {total} rows",
  rowCount: "{count} rows",
  copied: "Copied {text}",
  copyFailed: "Could not copy",
  historyEmpty: "Nothing yet.",
  noResults: "The result has 0 rows.",
  statsSongs: "Songs",
  statsAlbums: "Albums",
  statsSingers: "Singers",
  dbReset: "Data restored",
  initFailed: "Could not load the database: {message}",
};

export const messages: Record<Lang, Record<MessageKey, string>> = { ja, en };

export function currentLang(): Lang {
  return document.documentElement.lang === "en" ? "en" : "ja";
}

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  return Object.entries(values)
    .values()
    .reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      messages[currentLang()][key],
    );
}
