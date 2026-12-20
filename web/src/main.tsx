import "./style.css";
import type { JSX } from "jsx-dom/min";
import { buildDb, data, initDb, runQuery, type QueryResult } from "./db.ts";
import { currentLang, t, type MessageKey } from "./i18n.ts";

type Cell = string | number | Uint8Array | null;

const SAMPLES: { label: MessageKey; sql: string }[] = [
  {
    label: "sampleAllSongs",
    sql: `SELECT title, released, ss.singer
FROM song
LEFT JOIN (
  SELECT song_id, group_concat(singer.name, '・') AS singer
  FROM song_singer
  LEFT JOIN singer ON singer.id = song_singer.singer_id
  GROUP BY song_id
) AS ss ON ss.song_id = song.id
ORDER BY released, id;`,
  },
  {
    label: "sampleRemixes",
    sql: `SELECT s.title, s.released, w.title AS work,
  group_concat(p.name, '・') AS creator
FROM song s
JOIN work w ON w.id = s.work_id
JOIN work_creator wc ON wc.work_id = w.id
JOIN person p ON p.id = wc.person_id
WHERE w.id NOT IN (
  SELECT wc2.work_id
  FROM work_creator wc2
  JOIN person p2 ON p2.id = wc2.person_id
  WHERE p2.name = 'いよわ'
)
GROUP BY s.id
ORDER BY s.released, s.id;`,
  },
  {
    label: "sampleOriginals",
    sql: `SELECT title, released, ss.singer
FROM song
LEFT JOIN (
  SELECT song_id, group_concat(singer.name, '・') AS singer
  FROM song_singer
  LEFT JOIN singer ON singer.id = song_singer.singer_id
  GROUP BY song_id
) AS ss ON ss.song_id = song.id
WHERE song.work_id IN (
  SELECT wc.work_id
  FROM work_creator wc
  JOIN person p ON p.id = wc.person_id
  WHERE p.name = 'いよわ'
)
ORDER BY released, id;`,
  },
  {
    label: "sampleVocaloidSongs",
    sql: `SELECT title, released, ss.singer
FROM song
LEFT JOIN (
  SELECT song_id, group_concat(singer.name, '・') AS singer
  FROM song_singer
  LEFT JOIN singer ON singer.id = song_singer.singer_id
  GROUP BY song_id
) AS ss ON ss.song_id = song.id
WHERE song.id IN (
  SELECT ss2.song_id
  FROM song_singer ss2
  JOIN singer s2 ON s2.id = ss2.singer_id
  WHERE s2.is_vocaloid = 1
)
ORDER BY released, id;`,
  },
  {
    label: "sampleSongsBySinger",
    sql: `SELECT s.name AS singer, COUNT(*) AS songs
FROM song_singer ss
JOIN singer s ON s.id = ss.singer_id
GROUP BY s.name
ORDER BY songs DESC, singer;`,
  },
  {
    label: "sampleSongLinks",
    sql: `SELECT s.title, l.platform, as_anchor(l.platform, l.url) AS link
FROM song s
JOIN song_link l ON l.song_id = s.id
ORDER BY s.released, s.id
LIMIT 50;`,
  },
  {
    label: "sampleAlbumTracks",
    sql: `SELECT a.title AS album, t.track_no, s.title AS song
FROM album a
JOIN track t ON t.album_id = a.id
JOIN song s ON s.id = t.song_id
ORDER BY a.released, t.track_no
LIMIT 50;`,
  },
  {
    label: "sampleSongsByYear",
    sql: `SELECT substr(released, 1, 4) AS year, COUNT(*) AS songs
FROM song
GROUP BY year
ORDER BY year;`,
  },
  {
    label: "sampleInstrumentals",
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

/* {"href":完全なURL,"text":表示文字列} のJSONセルをリンクにする（as_anchor 用） */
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
  const href = urlHref(record["href"]);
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
              {t("showingRows", { total: result.values.length, shown: MAX_SHOWN_ROWS })}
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
              {t("rowCount", { count: data.tables[info.name]?.rows.length ?? 0 })}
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

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} not found`);
  return found as T;
}

let lastResult: QueryResult | null = null;
let history: string[] = [];
let toastTimer: number | undefined;

function toast(message: string): void {
  const node = el<HTMLDivElement>("toast");
  node.textContent = message;
  node.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    node.hidden = true;
  }, 2000);
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t("copied", { text }));
  } catch {
    toast(t("copyFailed"));
  }
}

function renderHistory(): void {
  const container = el<HTMLDivElement>("history");
  if (history.length === 0) {
    container.replaceChildren(<p class="text-sm text-fg-muted">{t("historyEmpty")}</p>);
    return;
  }
  container.replaceChildren(
    ...history.map((query) => (
      <button
        type="button"
        class="btn text-start font-mono text-sm"
        onClick={() => {
          el<HTMLTextAreaElement>("editor").value = query;
        }}
      >
        {query.split("\n")[0] ?? ""}
      </button>
    )),
  );
}

function run(query: string): void {
  const status = el<HTMLParagraphElement>("status");
  const container = el<HTMLDivElement>("results");
  try {
    const results = runQuery(query);
    lastResult = results.at(-1) ?? null;
    el<HTMLButtonElement>("download").disabled = !lastResult;
    container.replaceChildren(resultsView(results));
    if (results.length === 0) {
      status.textContent = t("noResults");
    } else {
      const totalRows = results.reduce((sum, r) => sum + r.values.length, 0);
      status.textContent = t("rowCount", { count: totalRows });
    }
    if (history[0] !== query) {
      history = [query, ...history].slice(0, 20);
      renderHistory();
    }
  } catch (error) {
    lastResult = null;
    el<HTMLButtonElement>("download").disabled = true;
    container.replaceChildren();
    status.replaceChildren(
      <span class="error">{error instanceof Error ? error.message : String(error)}</span>,
    );
  }
}

function downloadCsv(): void {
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
}

function renderStats(): void {
  const stats: [MessageKey, string][] = [
    ["statsSongs", "song"],
    ["statsAlbums", "album"],
    ["statsSingers", "singer"],
  ];
  el<HTMLUListElement>("stats").replaceChildren(
    ...stats.map(([label, table]) => (
      <li>
        {t(label)} <strong>{data.tables[table]?.rows.length ?? 0}</strong>
      </li>
    )),
  );
}

function renderSamples(): void {
  el<HTMLDivElement>("samples").replaceChildren(
    ...SAMPLES.map((sample) => (
      <button
        type="button"
        class="btn text-start"
        onClick={() => {
          el<HTMLTextAreaElement>("editor").value = sample.sql;
          run(sample.sql);
        }}
      >
        {t(sample.label)}
      </button>
    )),
  );
}

async function main(): Promise<void> {
  const editor = el<HTMLTextAreaElement>("editor");
  editor.value = SAMPLES[0]?.sql ?? "";
  renderStats();
  renderSamples();
  el<HTMLDivElement>("tables").replaceChildren(
    tablesView(
      (text) => void copyText(text),
      (table) => {
        const query = `SELECT * FROM ${table} LIMIT 100;`;
        editor.value = query;
        run(query);
        window.scrollTo({ top: 0, behavior: "smooth" });
      },
    ),
  );
  renderHistory();

  const langSwitcher = el<HTMLSelectElement>("lang-switcher");
  langSwitcher.addEventListener("change", () => {
    const lang = langSwitcher.value;
    document.cookie = `language=${lang}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax; Secure`;
    if (lang !== currentLang()) location.href = `../${lang}/`;
  });

  el<HTMLButtonElement>("run").addEventListener("click", () => run(editor.value));
  editor.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      run(editor.value);
    }
  });
  el<HTMLButtonElement>("download").addEventListener("click", downloadCsv);
  el<HTMLButtonElement>("reset").addEventListener("click", () => {
    buildDb();
    toast(t("dbReset"));
    run(editor.value);
  });
  el<HTMLButtonElement>("history-clear").addEventListener("click", () => {
    history = [];
    renderHistory();
  });

  el<HTMLParagraphElement>("status").textContent = t("loading");
  await initDb();
  run(editor.value);
}

void main().catch((error: unknown) => {
  el<HTMLParagraphElement>("status").replaceChildren(
    <span class="error">
      {t("initFailed", { message: error instanceof Error ? error.message : String(error) })}
    </span>,
  );
});
