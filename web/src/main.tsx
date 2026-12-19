import "./style.css";
import type { JSX } from "jsx-dom/min";
import { buildDb, data, initDb, runQuery, type QueryResult } from "./db.ts";

type Cell = string | number | Uint8Array | null;

const SAMPLES: { label: string; sql: string }[] = [
  {
    label: "歌手別曲数",
    sql: `SELECT s.name AS singer, COUNT(*) AS songs
FROM song_singer ss
JOIN singer s ON s.id = ss.singer_id
GROUP BY s.name
ORDER BY songs DESC, singer;`,
  },
  {
    label: "最新の曲",
    sql: `SELECT title, released
FROM song
ORDER BY released DESC, id DESC
LIMIT 20;`,
  },
  {
    label: "曲リンク（to_url）",
    sql: `SELECT s.title, l.platform, to_url(l.platform, l.url) AS link
FROM song s
JOIN song_link l ON l.song_id = s.id
ORDER BY s.released, s.id
LIMIT 50;`,
  },
  {
    label: "アルバム収録曲",
    sql: `SELECT a.title AS album, t.track_no, s.title AS song
FROM album a
JOIN track t ON t.album_id = a.id
JOIN song s ON s.id = t.song_id
ORDER BY a.released, t.track_no
LIMIT 50;`,
  },
  {
    label: "年別曲数",
    sql: `SELECT substr(released, 1, 4) AS year, COUNT(*) AS songs
FROM song
GROUP BY year
ORDER BY year;`,
  },
  {
    label: "インスト曲",
    sql: `SELECT title, released
FROM song
WHERE id NOT IN (SELECT song_id FROM song_singer)
ORDER BY released;`,
  },
];

const MAX_SHOWN_ROWS = 500;

/* ---- 結果セルの表示 ---- */

function urlHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  return /^https?:\/\/\S+$/i.test(url) ? url : null;
}

/* {"url":完全なURL,"text":表示文字列} のJSONセルをリンクにする（to_url 用） */
function jsonLink(value: unknown): { href: string; text: string } | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s.startsWith("{")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(s);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const href = urlHref(record["url"]);
  if (!href) return null;
  const textValue = record["text"];
  let text = href;
  if (typeof textValue === "string" && textValue !== "") {
    text = textValue;
  } else if (
    (typeof textValue === "number" || typeof textValue === "boolean") &&
    String(textValue) !== ""
  ) {
    text = String(textValue);
  }
  return { href, text };
}

function formatCell(value: Cell): { text: string; num: boolean } | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return { text: String(value), num: true };
  if (value instanceof Uint8Array) {
    let hex = "";
    for (const b of value) hex += b.toString(16).padStart(2, "0");
    return { text: `x'${hex}'`, num: false };
  }
  return { text: String(value), num: false };
}

function resultCell(raw: Cell): JSX.Element {
  const cell = formatCell(raw);
  if (cell === null) {
    return (
      <td class="pi-s-1 pb-s-2 align-top whitespace-nowrap">
        <span class="text-fg-muted italic">NULL</span>
      </td>
    );
  }
  const link = jsonLink(raw);
  if (link) {
    return (
      <td class="pi-s-1 pb-s-2 align-top whitespace-nowrap">
        <a href={link.href} target="_blank" rel="noopener">
          {link.text}
        </a>
      </td>
    );
  }
  const href = urlHref(raw);
  if (href) {
    return (
      <td class="pi-s-1 pb-s-2 align-top whitespace-nowrap">
        <a href={href} target="_blank" rel="noopener">
          {cell.text}
        </a>
      </td>
    );
  }
  if (cell.num) {
    return (
      <td class="pi-s-1 pb-s-2 text-end align-top tabular-nums whitespace-nowrap">{cell.text}</td>
    );
  }
  return <td class="pi-s-1 pb-s-2 align-top whitespace-nowrap">{cell.text}</td>;
}

function resultsView(results: QueryResult[]): JSX.Element {
  return (
    <>
      {results.map((result) => (
        <div>
          <table class="inline-full border-collapse text-sm">
            <thead>
              <tr>
                {result.columns.map((c) => (
                  <th class="whitespace-nowrap border-be-2 border-fg pi-s-1 pb-s-2 text-start font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.values.slice(0, MAX_SHOWN_ROWS).map((row) => (
                <tr class="even:bg-row-alt hover:bg-accent-subtle">
                  {row.map((raw) => resultCell(raw))}
                </tr>
              ))}
            </tbody>
          </table>
          {result.values.length > MAX_SHOWN_ROWS && (
            <p class="mbs-s-2 text-sm text-fg-muted">
              {result.values.length} 行中 {MAX_SHOWN_ROWS} 行を表示しています。
            </p>
          )}
        </div>
      ))}
    </>
  ) as JSX.Element;
}

/* ---- テーブル詳細 ---- */

interface ColumnInfo {
  name: string;
  type: string;
  constraints: string[];
}

interface TableInfo {
  name: string;
  columns: ColumnInfo[];
  tableConstraints: string[];
}

function parseSchema(ddl: string): TableInfo[] {
  const tables: TableInfo[] = [];
  for (const match of ddl.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)) {
    const [, tableName, body] = match;
    if (tableName === undefined || body === undefined) continue;
    const columns: ColumnInfo[] = [];
    const tableConstraints: string[] = [];
    for (const rawLine of body.split("\n")) {
      const line = rawLine.trim().replace(/,$/, "");
      if (!line) continue;
      if (/^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY)\b/.test(line)) {
        tableConstraints.push(line);
        continue;
      }
      const column = line.match(/^(\w+)\s+(\w+)(.*)$/);
      if (!column) continue;
      const [, name, type, rest] = column;
      if (name === undefined || type === undefined || rest === undefined) continue;
      const constraints: string[] = [];
      if (/\bPRIMARY KEY\b/.test(rest)) constraints.push("PRIMARY KEY");
      const ref = rest.match(/\bREFERENCES\s+(\w+)\((\w+)\)/);
      if (ref?.[1] !== undefined && ref[2] !== undefined)
        constraints.push(`FOREIGN KEY → ${ref[1]}(${ref[2]})`);
      if (/\bNOT NULL\b/.test(rest)) constraints.push("NOT NULL");
      if (/\bUNIQUE\b/.test(rest)) constraints.push("UNIQUE");
      const check = rest.match(/\bCHECK\s*(\([\s\S]*\))\s*(--.*)?$/);
      if (check?.[1] !== undefined) constraints.push(`CHECK ${check[1]}`);
      const def = rest.match(/\bDEFAULT\s+(\S+)/);
      if (def?.[1] !== undefined) constraints.push(`DEFAULT ${def[1]}`);
      columns.push({ name, type, constraints });
    }
    tables.push({ name: tableName, columns, tableConstraints });
  }
  return tables;
}

function tablesView(onCopy: (text: string) => void, onPeek: (table: string) => void): JSX.Element {
  const copy =
    (text: string) => (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      event.preventDefault();
      event.stopPropagation();
      onCopy(text);
    };
  return (
    <>
      {parseSchema(data.ddl).map((info) => (
        <details class="border-be border-border">
          <summary class="tbl-head">
            <span class="tbl-toggle" aria-hidden="true">
              ▶
            </span>
            <button type="button" class="name-btn font-semibold" onClick={copy(info.name)}>
              {info.name}
            </button>
            <span class="ms-auto text-sm text-fg-muted">
              {data.tables[info.name]?.rows.length ?? 0} 行
            </span>
          </summary>
          <div class="pbe-s0 ps-s3 pe-s-2">
            <ul>
              {info.columns.map((col) => (
                <li class="flex flex-wrap items-baseline gap-x-s-1">
                  <button type="button" class="name-btn" onClick={copy(col.name)}>
                    {col.name}
                  </button>
                  <span class="font-mono text-sm text-fg-muted">{col.type}</span>
                  {col.constraints.map((c) => (
                    <span class="constraint font-mono">{c}</span>
                  ))}
                </li>
              ))}
            </ul>
            {info.tableConstraints.length > 0 && (
              <ul class="mbs-s-3">
                {info.tableConstraints.map((c) => (
                  <li class="constraint pb-s-3 font-mono">{c}</li>
                ))}
              </ul>
            )}
            <button
              type="button"
              class="peek mbs-s-1 font-mono"
              aria-label={`Run SELECT * FROM ${info.name}`}
              onClick={() => onPeek(info.name)}
            >
              Run SELECT *
            </button>
          </div>
        </details>
      ))}
    </>
  ) as JSX.Element;
}

/* ---- アプリ ---- */

function App(): JSX.Element {
  let lastResult: QueryResult | null = null;
  let history: string[] = [];
  let toastTimer: number | undefined;

  const toastNode = (<div class="toast" role="status" hidden />) as unknown as HTMLDivElement;
  const toast = (message: string): void => {
    toastNode.textContent = message;
    toastNode.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastNode.hidden = true;
    }, 2000);
  };

  const copyText = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${text} をコピーしました`);
    } catch {
      toast("コピーできませんでした");
    }
  };

  const editor = (
    <textarea
      class="editor"
      rows={7}
      spellCheck={false}
      aria-label="SQL"
      onKeyDown={(event: {
        ctrlKey: boolean;
        metaKey: boolean;
        key: string;
        preventDefault: () => void;
      }) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          run(editor.value);
        }
      }}
    />
  ) as unknown as HTMLTextAreaElement;
  editor.value = SAMPLES[0]?.sql ?? "";

  const statusNode = (
    <p class="mbs-s-1 text-sm" role="status" />
  ) as unknown as HTMLParagraphElement;
  const resultsNode = (<div class="mbs-s-2 overflow-x-auto" />) as unknown as HTMLDivElement;
  const downloadButton = (
    <button type="button" class="btn" disabled onClick={() => downloadCsv()}>
      CSVダウンロード
    </button>
  ) as unknown as HTMLButtonElement;
  const historyNode = (<div class="mbs-s-1 flex flex-col gap-s-2" />) as unknown as HTMLDivElement;

  const renderHistory = (): void => {
    if (history.length === 0) {
      historyNode.replaceChildren(<p class="text-sm text-fg-muted">まだありません。</p>);
      return;
    }
    historyNode.replaceChildren(
      ...history.map((query) => (
        <button
          type="button"
          class="btn text-start font-mono text-sm"
          onClick={() => {
            editor.value = query;
          }}
        >
          {query.split("\n")[0] ?? ""}
        </button>
      )),
    );
  };

  const run = (query: string): void => {
    try {
      const results = runQuery(query);
      lastResult = results.at(-1) ?? null;
      downloadButton.disabled = !lastResult;
      resultsNode.replaceChildren(resultsView(results));
      if (results.length === 0) {
        statusNode.textContent = "結果はありません（0行）。";
      } else {
        const totalRows = results.reduce((sum, r) => sum + r.values.length, 0);
        statusNode.textContent = `${totalRows} 行`;
      }
      if (history[0] !== query) {
        history = [query, ...history].slice(0, 20);
        renderHistory();
      }
    } catch (error) {
      lastResult = null;
      downloadButton.disabled = true;
      resultsNode.replaceChildren();
      statusNode.replaceChildren(
        <span class="error">{error instanceof Error ? error.message : String(error)}</span>,
      );
    }
  };

  const downloadCsv = (): void => {
    if (!lastResult) return;
    const quote = (value: Cell): string => {
      if (value === null) return "";
      const text = value instanceof Uint8Array ? (formatCell(value)?.text ?? "") : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      lastResult.columns.map((c) => quote(c)).join(","),
      ...lastResult.values.map((row) => row.map(quote).join(",")),
    ];
    const blob = new Blob([lines.join("\n") + "\n"], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "iyowa-db-result.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const stats: [string, string][] = [
    ["曲", "song"],
    ["アルバム", "album"],
    ["歌手", "singer"],
  ];

  const page = (
    <>
      <main class="mi-auto max-inline-page pi-s0 pb-s2 sm:pi-s1">
        <header class="mbe-s2">
          <h1 class="text-2xl font-bold">iyowa-db SQL</h1>
          <p class="mbs-s-3 text-sm text-fg-muted">
            いよわの曲・アルバム・歌手のデータをSQLで検索できます。
          </p>
          <ul class="mbs-s0 flex flex-wrap gap-x-s1 gap-y-s-3 text-sm">
            {stats.map(([label, table]) => (
              <li>
                {label} <strong>{data.tables[table]?.rows.length ?? 0}</strong>
              </li>
            ))}
          </ul>
        </header>

        <section aria-labelledby="editor-heading">
          <h2 id="editor-heading" class="sr-only">
            SQLエディタ
          </h2>
          {editor}
          <div class="mbs-s-1 flex flex-wrap items-center gap-s-2">
            <button type="button" class="btn btn-run" onClick={() => run(editor.value)}>
              実行
            </button>
            {downloadButton}
            <button
              type="button"
              class="btn"
              onClick={() => {
                buildDb();
                toast("DBをリセットしました");
                run(editor.value);
              }}
            >
              DBリセット
            </button>
            <span class="text-xs text-fg-muted">Ctrl / Cmd + Enter で実行</span>
          </div>
          {statusNode}
          {resultsNode}
        </section>

        <section aria-labelledby="samples-heading" class="mbs-s2">
          <h2 id="samples-heading" class="text-lg font-bold">
            サンプルクエリ
          </h2>
          <div class="mbs-s-1 flex flex-col gap-s-2">
            {SAMPLES.map((sample) => (
              <button
                type="button"
                class="btn text-start"
                onClick={() => {
                  editor.value = sample.sql;
                  run(sample.sql);
                }}
              >
                {sample.label}
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="tables-heading" class="mbs-s2">
          <h2 id="tables-heading" class="text-lg font-bold">
            テーブル
          </h2>
          <p class="mbs-s-3 text-sm text-fg-muted">
            行をタップでカラム表示、テーブル名・カラム名をタップでコピーできます。
          </p>
          <div class="mbs-s-1">
            {tablesView(
              (text) => void copyText(text),
              (table) => {
                const query = `SELECT * FROM ${table} LIMIT 100;`;
                editor.value = query;
                run(query);
                window.scrollTo({ top: 0, behavior: "smooth" });
              },
            )}
          </div>
        </section>

        <section aria-labelledby="history-heading" class="mbs-s2">
          <div class="flex items-center gap-s-1">
            <h2 id="history-heading" class="text-lg font-bold">
              履歴
            </h2>
            <button
              type="button"
              class="btn"
              onClick={() => {
                history = [];
                renderHistory();
              }}
            >
              クリア
            </button>
          </div>
          {historyNode}
        </section>

        <footer class="mbs-s3 border-bs border-border pbs-s0 text-xs text-fg-muted">
          <p>
            エンジンは sql.js（SQLite）です。DuckDB とは方言が異なります （ENUM は CHECK 制約、DATE
            は文字列、BOOLEAN は 1 / 0）。
            <code class="font-mono">to_url(platform, link)</code>
            はリンク先URLと表示テキストのJSONを返し、結果ではリンクとして表示されます。
          </p>
        </footer>
      </main>
      {toastNode}
    </>
  ) as JSX.Element;

  renderHistory();
  statusNode.textContent = "読み込み中…";
  void (async () => {
    try {
      await initDb();
      run(editor.value);
    } catch (error) {
      statusNode.replaceChildren(
        <span class="error">
          初期化に失敗しました: {error instanceof Error ? error.message : String(error)}
        </span>,
      );
    }
  })();

  return page;
}

const root = document.getElementById("app");
if (!root) throw new Error("#app not found");
root.replaceChildren(<App />);
