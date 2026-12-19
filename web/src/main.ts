import "virtual:uno.css";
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

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} not found`);
  return found as T;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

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
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  toast(`${text} をコピーしました`);
}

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

let lastResult: QueryResult | null = null;

function renderResults(results: QueryResult[]): void {
  const container = el<HTMLDivElement>("results");
  const status = el<HTMLParagraphElement>("status");
  const download = el<HTMLButtonElement>("download");
  lastResult = results.at(-1) ?? null;
  download.disabled = !lastResult;

  if (results.length === 0) {
    container.innerHTML = "";
    status.textContent = "結果はありません（0行）。";
    return;
  }

  let totalRows = 0;
  let html = "";
  for (const result of results) {
    totalRows += result.values.length;
    const shown = result.values.slice(0, MAX_SHOWN_ROWS);
    html += `<table class="w-full border-collapse text-[0.92rem]"><thead><tr>${result.columns
      .map(
        (c) =>
          `<th class="whitespace-nowrap border-b-2 border-ink px-3 py-2 text-left font-semibold">${esc(c)}</th>`,
      )
      .join("")}</tr></thead><tbody>`;
    for (const row of shown) {
      html +=
        '<tr class="even:bg-zebra hover:bg-accent-soft">' +
        row
          .map((raw) => {
            const cell = formatCell(raw);
            if (cell === null) {
              return '<td class="px-3 py-[0.45rem] align-top [overflow-wrap:anywhere]"><span class="text-muted italic">NULL</span></td>';
            }
            const link = jsonLink(raw);
            if (link) {
              return `<td class="px-3 py-[0.45rem] align-top [overflow-wrap:anywhere]"><a href="${esc(link.href)}" target="_blank" rel="noopener">${esc(link.text)}</a></td>`;
            }
            const href = urlHref(raw);
            if (href) {
              return `<td class="px-3 py-[0.45rem] align-top [overflow-wrap:anywhere]"><a href="${esc(href)}" target="_blank" rel="noopener">${esc(cell.text)}</a></td>`;
            }
            if (cell.num)
              return `<td class="px-3 py-[0.45rem] text-right align-top tabular-nums [overflow-wrap:anywhere]">${esc(cell.text)}</td>`;
            return `<td class="px-3 py-[0.45rem] align-top [overflow-wrap:anywhere]">${esc(cell.text)}</td>`;
          })
          .join("") +
        "</tr>";
    }
    html += "</tbody></table>";
    if (result.values.length > MAX_SHOWN_ROWS) {
      html += `<p class="mt-2 text-sm text-muted">${result.values.length} 行中 ${MAX_SHOWN_ROWS} 行を表示しています。</p>`;
    }
  }
  container.innerHTML = html;
  status.textContent = `${totalRows} 行`;
}

/* ---- 履歴 ---- */

const history: string[] = [];

function renderHistory(): void {
  const container = el<HTMLDivElement>("history");
  if (history.length === 0) {
    container.innerHTML = `<p class="text-sm text-muted">まだありません。</p>`;
    return;
  }
  container.innerHTML = history
    .map(
      (sql, i) =>
        `<button type="button" class="btn text-left font-mono text-sm" data-history="${i}">${esc(sql.split("\n")[0] ?? "")}</button>`,
    )
    .join("");
  container.querySelectorAll<HTMLButtonElement>("[data-history]").forEach((button) => {
    button.addEventListener("click", () => {
      const sql = history[Number(button.dataset["history"])];
      if (sql) el<HTMLTextAreaElement>("editor").value = sql;
    });
  });
}

/* ---- 実行 ---- */

function run(sql: string): void {
  const status = el<HTMLParagraphElement>("status");
  const container = el<HTMLDivElement>("results");
  try {
    const results = runQuery(sql);
    renderResults(results);
    if (history[0] !== sql) {
      history.unshift(sql);
      if (history.length > 20) history.pop();
      renderHistory();
    }
  } catch (error) {
    lastResult = null;
    el<HTMLButtonElement>("download").disabled = true;
    container.innerHTML = "";
    status.innerHTML = `<span class="error">${esc(error instanceof Error ? error.message : String(error))}</span>`;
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

function renderTables(): void {
  const container = el<HTMLDivElement>("tables");
  const infos = parseSchema(data.ddl);
  container.innerHTML = infos
    .map((info) => {
      const count = data.tables[info.name]?.rows.length ?? 0;
      const columns = info.columns
        .map(
          (col) => `<li class="flex flex-wrap items-baseline gap-x-3">
            <button type="button" class="name-btn" data-copy="${esc(col.name)}">${esc(col.name)}</button>
            <span class="font-mono text-sm text-muted">${esc(col.type)}</span>
            ${col.constraints.map((c) => `<span class="constraint font-mono">${esc(c)}</span>`).join("")}
          </li>`,
        )
        .join("");
      const tableConstraints = info.tableConstraints
        .map((c) => `<li class="constraint py-1 font-mono">${esc(c)}</li>`)
        .join("");
      return `<div class="border-b border-line">
        <div class="tbl-head" data-toggle="${esc(info.name)}" role="button" tabindex="0" aria-expanded="false">
          <span class="tbl-toggle" aria-hidden="true">▶</span>
          <button type="button" class="name-btn font-semibold" data-copy="${esc(info.name)}">${esc(info.name)}</button>
          <span class="ml-auto text-sm text-muted">${count} 行</span>
        </div>
        <div class="pb-4 pl-14 pr-2" data-detail="${esc(info.name)}" hidden>
          <ul>${columns}</ul>
          ${tableConstraints ? `<ul class="mt-1">${tableConstraints}</ul>` : ""}
          <button type="button" class="peek mt-3 font-mono" data-peek="${esc(info.name)}" aria-label="Run SELECT * FROM ${esc(info.name)}">Run SELECT *</button>
        </div>
      </div>`;
    })
    .join("");

  container.querySelectorAll<HTMLElement>("[data-copy]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      void copyText(node.dataset["copy"] ?? "");
    });
  });

  container.querySelectorAll<HTMLElement>("[data-toggle]").forEach((head) => {
    const toggle = (): void => {
      const name = head.dataset["toggle"] ?? "";
      const detail = container.querySelector<HTMLElement>(`[data-detail="${CSS.escape(name)}"]`);
      if (!detail) return;
      detail.hidden = !detail.hidden;
      head.setAttribute("aria-expanded", String(!detail.hidden));
      const icon = head.querySelector(".tbl-toggle");
      if (icon) icon.textContent = detail.hidden ? "▶" : "▼";
    };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggle();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>("[data-peek]").forEach((button) => {
    button.addEventListener("click", () => {
      const sql = `SELECT * FROM ${button.dataset["peek"]} LIMIT 100;`;
      el<HTMLTextAreaElement>("editor").value = sql;
      run(sql);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
}

/* ---- 初期化 ---- */

function renderStats(): void {
  const stats: [string, string][] = [
    ["曲", "song"],
    ["アルバム", "album"],
    ["歌手", "singer"],
  ];
  el<HTMLUListElement>("stats").innerHTML = stats
    .map(
      ([label, table]) =>
        `<li>${label} <strong>${data.tables[table]?.rows.length ?? 0}</strong></li>`,
    )
    .join("");
}

function renderSamples(): void {
  const container = el<HTMLDivElement>("samples");
  container.innerHTML = SAMPLES.map(
    (sample, i) =>
      `<button type="button" class="btn text-left" data-sample="${i}">${esc(sample.label)}</button>`,
  ).join("");
  container.querySelectorAll<HTMLButtonElement>("[data-sample]").forEach((button) => {
    button.addEventListener("click", () => {
      const sample = SAMPLES[Number(button.dataset["sample"])];
      if (!sample) return;
      el<HTMLTextAreaElement>("editor").value = sample.sql;
      run(sample.sql);
    });
  });
}

async function main(): Promise<void> {
  const editor = el<HTMLTextAreaElement>("editor");
  const firstSample = SAMPLES[0];
  if (firstSample) editor.value = firstSample.sql;
  renderStats();
  renderSamples();
  renderTables();
  renderHistory();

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
    toast("DBをリセットしました");
    run(editor.value);
  });
  el<HTMLButtonElement>("history-clear").addEventListener("click", () => {
    history.length = 0;
    renderHistory();
  });

  el<HTMLParagraphElement>("status").textContent = "読み込み中…";
  await initDb();
  run(editor.value);
}

void main().catch((error: unknown) => {
  el<HTMLParagraphElement>("status").innerHTML =
    `<span class="error">初期化に失敗しました: ${esc(error instanceof Error ? error.message : String(error))}</span>`;
});
