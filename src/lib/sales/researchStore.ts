import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db, saveSetting, setting, transaction } from "../db";
import {
  matchesExclusion,
  newTarget,
  sourceDomain,
  type Campaign,
} from "./campaign";
import {
  buildClientPresetColumns,
  defaultEmptyCell,
  parseResearchRowsFromText,
  syncExtractedFieldColumns,
  tableSettingsSchema,
  type ResearchCell,
  type ResearchColumn,
  type ResearchRowRecord,
  type ResearchTableDetail,
  type ResearchTableSummary,
  type TableSettings,
} from "./researchTable";
import { executeResearchRow, type ResearchEngineDeps } from "./researchEngine";
import { withReport } from "./meter";
import { getOwnCampaign, hasOwnKey } from "../gtm/access";
import { loadCampaignPortfolio, registerClientId } from "./onboardingStore";

interface StoredTableBody {
  settings: TableSettings;
  columns: ResearchColumn[];
}

function defaultStarterColumns(): ResearchColumn[] {
  return syncExtractedFieldColumns([
    {
      id: "company_fit",
      key: "company_fit",
      label: "B2B Capability & Offer Fit",
      kind: "ai_research",
      outputType: "text",
      options: [],
      modelTier: "fast",
      searchDepth: "site_and_web",
      prompt:
        "Research {{company}} ({{website}}). Summarize what they build/sell, key target buyers, and field 'buying_signal' for recent hiring/product announcements.",
      outputFields: [
        {
          key: "buying_signal",
          label: "Buying Signal",
          outputType: "text",
        },
      ],
      condition: null,
    },
    {
      id: "decision_maker",
      key: "decision_maker",
      label: "Decision-Maker & LinkedIn",
      kind: "decision_maker",
      outputType: "text",
      options: [],
      modelTier: "fast",
      searchDepth: "site_and_web",
      prompt:
        "Find a senior decision-maker (Founder, VP Engineering, Head of Operations) at {{company}} ({{domain}}) with a public LinkedIn URL.",
      outputFields: [],
      condition: { columnId: "company_fit", operator: "not_empty" },
    },
  ]);
}

function parseTableBody(raw: string): StoredTableBody {
  const parsed = JSON.parse(raw) as Partial<StoredTableBody>;
  const settings = tableSettingsSchema.parse(parsed.settings ?? {});
  const columns = Array.isArray(parsed.columns)
    ? syncExtractedFieldColumns(parsed.columns)
    : [];
  return { settings, columns };
}

function mapRow(row: Record<string, unknown>): ResearchRowRecord {
  return {
    id: String(row.id),
    tableId: String(row.table_id),
    position: Number(row.position),
    company: String(row.company),
    website: String(row.website),
    domain: String(row.domain),
    meta: JSON.parse(String(row.meta || "{}")) as ResearchRowRecord["meta"],
    cells: JSON.parse(String(row.cells || "{}")) as Record<
      string,
      ResearchCell
    >,
    state: String(row.state) as ResearchRowRecord["state"],
    updatedAt: Number(row.updated_at),
  };
}

function computeTableCostAndStatus(rows: ResearchRowRecord[]) {
  let doneRows = 0;
  let activeRows = 0;
  let errorRows = 0;
  let totalCostUsd = 0;
  let totalTokens = 0;

  for (const r of rows) {
    if (r.state === "done") doneRows++;
    else if (r.state === "queued" || r.state === "running") activeRows++;
    else if (r.state === "error") errorRows++;

    for (const c of Object.values(r.cells)) {
      totalCostUsd += c.costUsd || 0;
      totalTokens += c.tokens || 0;
    }
  }

  return {
    rowCount: rows.length,
    doneRows,
    activeRows,
    errorRows,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalTokens,
  };
}

export function listResearchTables(): ResearchTableSummary[] {
  const tableRows = db()
    .prepare("SELECT * FROM research_tables ORDER BY updated_at DESC")
    .all() as Array<Record<string, unknown>>;

  return tableRows.map((tr) => {
    const id = String(tr.id);
    const body = parseTableBody(String(tr.body));
    const rows = (
      db()
        .prepare(
          "SELECT * FROM research_rows WHERE table_id=? ORDER BY position ASC",
        )
        .all(id) as Array<Record<string, unknown>>
    ).map(mapRow);
    const stats = computeTableCostAndStatus(rows);

    return {
      id,
      name: String(tr.name),
      clientId: String(tr.client_id),
      createdAt: String(tr.created_at),
      updatedAt: String(tr.updated_at),
      columnCount: body.columns.length,
      ...stats,
    };
  });
}

export function getResearchTable(id: string): ResearchTableDetail | null {
  const tr = db()
    .prepare("SELECT * FROM research_tables WHERE id=?")
    .get(id) as Record<string, unknown> | undefined;
  if (!tr) return null;
  const body = parseTableBody(String(tr.body));
  const rows = (
    db()
      .prepare(
        "SELECT * FROM research_rows WHERE table_id=? ORDER BY position ASC",
      )
      .all(id) as Array<Record<string, unknown>>
  ).map(mapRow);
  const stats = computeTableCostAndStatus(rows);

  return {
    id,
    name: String(tr.name),
    clientId: String(tr.client_id),
    createdAt: String(tr.created_at),
    updatedAt: String(tr.updated_at),
    settings: body.settings,
    columns: body.columns,
    rows,
    columnCount: body.columns.length,
    ...stats,
  };
}

function insertRowsTx(
  sql: DatabaseSync,
  tableId: string,
  candidates: Array<{
    company: string;
    website: string;
    domain: string;
    sourceNote?: string;
    importedFrom?: string;
  }>,
): number {
  if (candidates.length === 0) return 0;
  const existingRows = sql
    .prepare(
      "SELECT domain, COALESCE(MAX(position), 0) AS maxPos FROM research_rows WHERE table_id=?",
    )
    .all(tableId) as Array<{ domain: string; maxPos: number }>;
  const existingDomains = new Set(
    (
      sql
        .prepare("SELECT domain FROM research_rows WHERE table_id=?")
        .all(tableId) as Array<{ domain: string }>
    ).map((r) => r.domain.toLowerCase()),
  );
  const posRow = sql
    .prepare(
      "SELECT COALESCE(MAX(position), 0) AS maxPos FROM research_rows WHERE table_id=?",
    )
    .get(tableId) as { maxPos: number };
  void existingRows;
  let nextPos = (posRow?.maxPos ?? 0) + 1;
  const now = Date.now();
  let added = 0;

  for (const item of candidates) {
    const dom = item.domain.toLowerCase();
    if (!dom || existingDomains.has(dom)) continue;
    existingDomains.add(dom);
    sql
      .prepare(
        "INSERT INTO research_rows(id, table_id, position, company, website, domain, meta, cells, state, lease, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        crypto.randomUUID(),
        tableId,
        nextPos++,
        item.company.slice(0, 160),
        item.website.slice(0, 400),
        dom,
        JSON.stringify({
          sourceNote: item.sourceNote,
          importedFrom: item.importedFrom,
        }),
        JSON.stringify({}),
        "idle",
        null,
        now,
      );
    added++;
  }
  return added;
}

export function createResearchTable(input: {
  name: string;
  clientId?: string;
  useClientPreset?: boolean;
  seedSource?: "none" | "targets" | "dormant";
  rowsText?: string;
}): ResearchTableDetail {
  return transaction((sql) => {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const clientId = input.clientId?.trim() || "";
    let campaign: Campaign | null = null;
    if (clientId) {
      campaign = getOwnCampaign(loadCampaignPortfolio().portfolio, clientId);
    }

    const columns =
      input.useClientPreset !== false && campaign
        ? buildClientPresetColumns(campaign)
        : defaultStarterColumns();
    const body: StoredTableBody = {
      settings: tableSettingsSchema.parse({}),
      columns,
    };

    sql
      .prepare(
        "INSERT INTO research_tables(id, client_id, name, created_at, updated_at, body) VALUES (?,?,?,?,?,?)",
      )
      .run(
        id,
        clientId,
        input.name.trim().slice(0, 120) || "Untitled Research Table",
        now,
        now,
        JSON.stringify(body),
      );

    const rowsToInsert: Array<{
      company: string;
      website: string;
      domain: string;
      sourceNote?: string;
      importedFrom?: string;
    }> = [];

    if (campaign && input.seedSource === "targets") {
      for (const t of campaign.targets) {
        if (t.review === "Excluded") continue;
        const dom = sourceDomain(t.source);
        if (!dom) continue;
        rowsToInsert.push({
          company: t.company,
          website: t.source,
          domain: dom,
          sourceNote: t.angle,
          importedFrom: "campaign_targets",
        });
      }
    } else if (campaign && input.seedSource === "dormant") {
      for (const d of campaign.intake?.answers.outbound.dormantLeads || []) {
        const dom = sourceDomain(d.website);
        if (!dom) continue;
        rowsToInsert.push({
          company: d.company,
          website: d.website,
          domain: dom,
          sourceNote: [d.source, d.note].filter(Boolean).join(" · "),
          importedFrom: "dormant_leads",
        });
      }
    }

    if (input.rowsText?.trim()) {
      for (const parsed of parseResearchRowsFromText(input.rowsText)) {
        rowsToInsert.push({ ...parsed, importedFrom: "csv_paste" });
      }
    }

    insertRowsTx(sql, id, rowsToInsert);
    return getResearchTable(id)!;
  });
}

export function deleteResearchTable(id: string): boolean {
  const res = db().prepare("DELETE FROM research_tables WHERE id=?").run(id);
  return Number(res.changes) > 0;
}

export function updateResearchTable(
  id: string,
  patch: {
    name?: string;
    clientId?: string;
    settings?: Partial<TableSettings>;
    columns?: ResearchColumn[];
    addRowsText?: string;
    seedSource?: "targets" | "dormant";
    deleteRowIds?: string[];
  },
): ResearchTableDetail | null {
  return transaction((sql) => {
    const tr = sql
      .prepare("SELECT * FROM research_tables WHERE id=?")
      .get(id) as Record<string, unknown> | undefined;
    if (!tr) return null;

    const currentBody = parseTableBody(String(tr.body));
    const nextName =
      patch.name !== undefined
        ? patch.name.trim().slice(0, 120) || String(tr.name)
        : String(tr.name);
    const nextClientId =
      patch.clientId !== undefined
        ? patch.clientId.trim()
        : String(tr.client_id);
    const nextSettings = patch.settings
      ? tableSettingsSchema.parse({
          ...currentBody.settings,
          ...patch.settings,
        })
      : currentBody.settings;
    const nextColumns = patch.columns
      ? syncExtractedFieldColumns(patch.columns)
      : currentBody.columns;

    const now = new Date().toISOString();
    sql
      .prepare(
        "UPDATE research_tables SET name=?, client_id=?, updated_at=?, body=? WHERE id=?",
      )
      .run(
        nextName,
        nextClientId,
        now,
        JSON.stringify({ settings: nextSettings, columns: nextColumns }),
        id,
      );

    if (patch.deleteRowIds?.length) {
      for (const rowId of patch.deleteRowIds) {
        sql
          .prepare("DELETE FROM research_rows WHERE id=? AND table_id=?")
          .run(rowId, id);
      }
    }

    if (patch.addRowsText?.trim()) {
      const parsed = parseResearchRowsFromText(patch.addRowsText).map((r) => ({
        ...r,
        importedFrom: "csv_paste",
      }));
      insertRowsTx(sql, id, parsed);
    }

    if (patch.seedSource && nextClientId) {
      const entry = getOwnCampaign(
        loadCampaignPortfolio().portfolio,
        nextClientId,
      );
      if (entry) {
        const list =
          patch.seedSource === "targets"
            ? entry.targets
                .filter(
                  (t) => t.review !== "Excluded" && sourceDomain(t.source),
                )
                .map((t) => ({
                  company: t.company,
                  website: t.source,
                  domain: sourceDomain(t.source),
                  sourceNote: t.angle,
                  importedFrom: "campaign_targets",
                }))
            : (entry.intake?.answers.outbound.dormantLeads || [])
                .filter((d) => sourceDomain(d.website))
                .map((d) => ({
                  company: d.company,
                  website: d.website,
                  domain: sourceDomain(d.website),
                  sourceNote: [d.source, d.note].filter(Boolean).join(" · "),
                  importedFrom: "dormant_leads",
                }));
        insertRowsTx(sql, id, list);
      }
    }

    return getResearchTable(id);
  });
}

export function queueResearchRun(
  tableId: string,
  options: {
    mode: "test_3" | "all_pending" | "selected" | "column" | "single_cell";
    rowIds?: string[];
    columnId?: string;
    kick?: boolean;
  },
): { queuedRows: number; skippedAlreadyDone: number } | null {
  const result = transaction((sql) => {
    const tr = sql
      .prepare("SELECT * FROM research_tables WHERE id=?")
      .get(tableId) as Record<string, unknown> | undefined;
    if (!tr) return null;

    const body = parseTableBody(String(tr.body));
    const runnableCols = body.columns.filter(
      (c) => c.kind !== "extracted_field",
    );
    let targetCols = runnableCols;
    if (
      (options.mode === "column" || options.mode === "single_cell") &&
      options.columnId
    ) {
      const exact = runnableCols.find(
        (c) =>
          c.id === options.columnId ||
          body.columns.some(
            (child) =>
              child.id === options.columnId && child.sourceColumnId === c.id,
          ),
      );
      targetCols = exact ? [exact] : [];
    }
    if (targetCols.length === 0)
      return { queuedRows: 0, skippedAlreadyDone: 0 };

    const allRows = (
      sql
        .prepare(
          "SELECT * FROM research_rows WHERE table_id=? ORDER BY position ASC",
        )
        .all(tableId) as Array<Record<string, unknown>>
    ).map(mapRow);

    const candidateRows =
      (options.mode === "selected" || options.mode === "single_cell") &&
      options.rowIds?.length
        ? allRows.filter((r) => options.rowIds!.includes(r.id))
        : allRows;

    const maxRows = options.mode === "test_3" ? 3 : body.settings.maxRowsPerRun;

    let queuedRows = 0;
    let skippedAlreadyDone = 0;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (const row of candidateRows) {
      if (queuedRows >= maxRows) break;
      const cellsToQueue = targetCols.filter((c) => {
        if (options.mode === "single_cell" || options.mode === "selected") {
          return true;
        }
        const cur = row.cells[c.id];
        return !cur || cur.status === "idle" || cur.status === "error";
      });

      if (cellsToQueue.length === 0) {
        skippedAlreadyDone++;
        continue;
      }

      const nextCells: Record<string, ResearchCell> = { ...row.cells };
      for (const col of cellsToQueue) {
        nextCells[col.id] = {
          ...(nextCells[col.id] || defaultEmptyCell()),
          status: "queued",
          updatedAt: nowIso,
        };
      }
      sql
        .prepare(
          "UPDATE research_rows SET cells=?, state='queued', lease=NULL, updated_at=? WHERE id=?",
        )
        .run(JSON.stringify(nextCells), nowMs, row.id);
      queuedRows++;
    }

    sql
      .prepare("UPDATE research_tables SET updated_at=? WHERE id=?")
      .run(nowIso, tableId);

    return { queuedRows, skippedAlreadyDone };
  });

  if (result && result.queuedRows > 0 && options.kick !== false) {
    kickResearchWorker();
  }
  return result;
}

export function stopResearchRun(tableId: string): number {
  return transaction((sql) => {
    const rows = (
      sql
        .prepare(
          "SELECT * FROM research_rows WHERE table_id=? AND state IN ('queued','running')",
        )
        .all(tableId) as Array<Record<string, unknown>>
    ).map(mapRow);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let stopped = 0;

    for (const r of rows) {
      const nextCells = { ...r.cells };
      for (const [k, cell] of Object.entries(nextCells)) {
        if (cell.status === "queued" || cell.status === "running") {
          nextCells[k] = { ...cell, status: "idle", updatedAt: nowIso };
        }
      }
      sql
        .prepare(
          "UPDATE research_rows SET cells=?, state='idle', lease=NULL, updated_at=? WHERE id=?",
        )
        .run(JSON.stringify(nextCells), nowMs, r.id);
      stopped++;
    }
    return stopped;
  });
}

export async function runNextResearchRow(
  deps?: ResearchEngineDeps,
): Promise<boolean> {
  const lease = crypto.randomUUID();
  const now = Date.now();
  const sql = db();

  const claimed = sql
    .prepare(
      "UPDATE research_rows SET lease=?, state='running', updated_at=? WHERE id=(SELECT id FROM research_rows WHERE state='queued' OR (state='running' AND updated_at<?) ORDER BY position ASC, updated_at ASC LIMIT 1) RETURNING *",
    )
    .get(lease, now, now - 240000) as Record<string, unknown> | undefined;

  if (!claimed) return false;
  const row = mapRow(claimed);

  try {
    const tr = sql
      .prepare("SELECT * FROM research_tables WHERE id=?")
      .get(row.tableId) as Record<string, unknown> | undefined;
    if (!tr) throw Error("Table removed.");

    const body = parseTableBody(String(tr.body));
    const clientId = String(tr.client_id || "");
    let campaign: Campaign | null = null;
    if (clientId) {
      campaign = getOwnCampaign(loadCampaignPortfolio().portfolio, clientId);
    }

    // Check table-level per-run USD ceiling across all rows in this table
    const spentRows = (
      sql
        .prepare("SELECT * FROM research_rows WHERE table_id=?")
        .all(row.tableId) as Array<Record<string, unknown>>
    ).map(mapRow);
    const currentSpent = computeTableCostAndStatus(spentRows).totalCostUsd;
    const maxUsd = body.settings.maxUsdPerRun;

    const targetColumnIds = new Set<string>();
    for (const col of body.columns) {
      if (row.cells[col.id]?.status === "queued") {
        targetColumnIds.add(col.id);
      }
    }

    if (targetColumnIds.size === 0) {
      sql
        .prepare(
          "UPDATE research_rows SET state='done', lease=NULL, updated_at=? WHERE id=? AND lease=?",
        )
        .run(Date.now(), row.id, lease);
      return true;
    }

    if (maxUsd > 0 && currentSpent >= maxUsd) {
      const nextCells = { ...row.cells };
      const errNow = new Date().toISOString();
      for (const colId of targetColumnIds) {
        nextCells[colId] = {
          ...(nextCells[colId] || defaultEmptyCell()),
          status: "error",
          displayValue: "USD run cap reached",
          error: `Table per-run USD ceiling ($${maxUsd.toFixed(2)}) reached.`,
          updatedAt: errNow,
        };
      }
      sql
        .prepare(
          "UPDATE research_rows SET cells=?, state='error', lease=NULL, updated_at=? WHERE id=? AND lease=?",
        )
        .run(JSON.stringify(nextCells), Date.now(), row.id, lease);
      return true;
    }

    const result = await withReport(`research:${row.tableId}`, () =>
      executeResearchRow({
        row,
        initialCells: row.cells,
        columns: body.columns,
        targetColumnIds,
        campaign,
        deps,
      }),
    );

    const anyError = Object.values(result.cells).some(
      (c) => c.status === "error",
    );
    const anyDone = Object.values(result.cells).some(
      (c) => c.status === "done",
    );
    const finalState: ResearchRowRecord["state"] =
      anyError && !anyDone ? "error" : "done";

    sql
      .prepare(
        "UPDATE research_rows SET cells=?, state=?, lease=NULL, updated_at=? WHERE id=? AND lease=?",
      )
      .run(JSON.stringify(result.cells), finalState, Date.now(), row.id, lease);

    sql
      .prepare("UPDATE research_tables SET updated_at=? WHERE id=?")
      .run(new Date().toISOString(), row.tableId);
  } catch (err) {
    const nextCells = { ...row.cells };
    const errNow = new Date().toISOString();
    const msg =
      err instanceof Error
        ? err.message
        : "Unexpected research execution error.";
    for (const [k, cell] of Object.entries(nextCells)) {
      if (cell.status === "queued" || cell.status === "running") {
        nextCells[k] = {
          ...cell,
          status: "error",
          displayValue: "Error",
          error: msg.slice(0, 320),
          updatedAt: errNow,
        };
      }
    }
    sql
      .prepare(
        "UPDATE research_rows SET cells=?, state='error', lease=NULL, updated_at=? WHERE id=? AND lease=?",
      )
      .run(JSON.stringify(nextCells), Date.now(), row.id, lease);
  }

  return true;
}

export function kickResearchWorker() {
  const g = globalThis as typeof globalThis & {
    researchDrainPromise?: Promise<void>;
  };
  if (g.researchDrainPromise) return;
  g.researchDrainPromise = (async () => {
    try {
      while (await runNextResearchRow()) {
        // continue draining queued rows sequentially
      }
    } finally {
      g.researchDrainPromise = undefined;
    }
  })();
}

/** Promote selected research table rows into Client Campaign targets while checking exclusions & duplicates. */
export function promoteRowsToCampaign(
  tableId: string,
  input: {
    clientId: string;
    rowIds: string[];
    angleColumnId?: string;
    buyerColumnId?: string;
  },
): {
  addedCount: number;
  skippedDuplicates: number;
  skippedExcluded: number;
} {
  return transaction(() => {
    const table = getResearchTable(tableId);
    if (!table) throw Error("Research table not found.");

    const data = loadCampaignPortfolio();
    const campaign = getOwnCampaign(data.portfolio, input.clientId);
    if (!campaign) {
      throw Error("Target client campaign not found.");
    }

    const existingDomains = new Set(
      campaign.targets.map((t) => sourceDomain(t.source)).filter(Boolean),
    );
    const existingIds = new Set(campaign.targets.map((t) => t.id));
    const selected = table.rows.filter((r) => input.rowIds.includes(r.id));

    let addedCount = 0;
    let skippedDuplicates = 0;
    let skippedExcluded = 0;
    const newTargets = [...campaign.targets];

    for (const row of selected) {
      if (newTargets.length >= 200) break;
      const dom = sourceDomain(row.website) || row.domain.toLowerCase();
      if (!dom) continue;

      if (matchesExclusion(campaign.exclusions, row.company, row.website)) {
        skippedExcluded++;
        continue;
      }
      if (existingDomains.has(dom)) {
        skippedDuplicates++;
        continue;
      }
      existingDomains.add(dom);

      // Find buyer / decision-maker info
      let buyerText = "";
      if (input.buyerColumnId && row.cells[input.buyerColumnId]) {
        const bCell = row.cells[input.buyerColumnId];
        const p = bCell.person;
        buyerText = p
          ? [p.fullName, p.title, p.email, p.linkedinUrl]
              .filter(Boolean)
              .join(" · ")
          : bCell.displayValue;
      } else {
        const dmCol = table.columns.find((c) => c.kind === "decision_maker");
        const emailCol = table.columns.find(
          (c) => c.kind === "email_waterfall",
        );
        const dmCell = dmCol ? row.cells[dmCol.id] : undefined;
        const emailCell = emailCol ? row.cells[emailCol.id] : undefined;
        const person = emailCell?.person || dmCell?.person;
        buyerText = person
          ? [person.fullName, person.title, person.email, person.linkedinUrl]
              .filter(Boolean)
              .join(" · ")
          : dmCell?.displayValue || "";
      }

      // Find outreach angle or strongest signal
      let angleText = row.meta.sourceNote || "";
      if (input.angleColumnId && row.cells[input.angleColumnId]) {
        const aCell = row.cells[input.angleColumnId];
        if (aCell.displayValue) angleText = aCell.displayValue;
      } else {
        const textCols = table.columns.filter(
          (c) =>
            (c.kind === "ai_research" || c.kind === "extracted_field") &&
            c.outputType === "text" &&
            row.cells[c.id]?.status === "done" &&
            row.cells[c.id]?.displayValue,
        );
        const angleCol =
          textCols.find((c) => /angle|outreach|pitch/i.test(c.label)) ||
          textCols[textCols.length - 1];
        if (angleCol) {
          const cell = row.cells[angleCol.id];
          const citeUrl = cell.citations[0]?.url;
          angleText = [cell.displayValue, citeUrl ? `(Source: ${citeUrl})` : ""]
            .filter(Boolean)
            .join(" ");
        }
      }

      let targetId = `${campaign.id}-ai-${newTargets.length + 1}`;
      while (existingIds.has(targetId)) {
        targetId += "x";
      }
      existingIds.add(targetId);

      const created = newTarget(
        targetId,
        row.company,
        row.website,
        (angleText || `AI Research lead from ${table.name}`).slice(0, 2400),
      );
      newTargets.push({
        ...created,
        buyer: buyerText.slice(0, 2400),
        next: "Review Marvoz AI findings and approve for outreach",
      });
      addedCount++;
    }

    if (addedCount > 0) {
      const currentStored = setting<{ revision: number; value: Campaign }>(
        "campaign:" + campaign.id,
      );
      const rev =
        currentStored?.revision ??
        (hasOwnKey(data.revisions, campaign.id)
          ? data.revisions[campaign.id]
          : 0);
      saveSetting("campaign:" + campaign.id, {
        revision: rev + 1,
        value: { ...campaign, targets: newTargets },
      });
      registerClientId(campaign.id);
    }

    return { addedCount, skippedDuplicates, skippedExcluded };
  });
}
