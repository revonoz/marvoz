"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Check,
  Download,
  ExternalLink,
  FlaskConical,
  Loader2,
  Mail,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
  X,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { ClientMeta } from "@/lib/sales/campaign";
import {
  FREE_PUBLIC_CONNECTORS,
  VENDOR_CATALOG,
  VENDOR_CATEGORY_LABELS,
  vendorCategories,
  type FreeConnectorId,
} from "@/lib/dataVendorsCatalog";
import {
  slugifyColumnKey,
  type ResearchCell,
  type ResearchColumn,
  type ColumnKind,
  type ColumnOutputType,
  type ConditionOperator,
  type ModelTier,
  type OutputFieldDef,
  type PromptDraft,
  type ResearchRowRecord,
  type ResearchTableDetail,
  type ResearchTableSummary,
  type SearchDepth,
} from "@/lib/sales/researchTable";

function csvEscape(val: unknown): string {
  const s = String(val ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ResearchModule() {
  const { role, basePath, expireSession } = useAdminSession();
  const isAdmin = role === "admin";
  const searchParams = useSearchParams();
  const requestedTable = searchParams.get("table") || "";

  const [tables, setTables] = useState<ResearchTableSummary[]>();
  const [clients, setClients] = useState<ClientMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string>(requestedTable);
  const [table, setTable] = useState<ResearchTableDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // Create table drawer
  const [listLoaded, setListLoaded] = useState(false);
  const [showNewTable, setShowNewTable] = useState(false);
  const [newName, setNewName] = useState("");
  const [newClientId, setNewClientId] = useState("");
  const [usePreset, setUsePreset] = useState(true);
  const [seedSource, setSeedSource] = useState<"none" | "targets" | "dormant">(
    "targets",
  );
  const [newRowsText, setNewRowsText] = useState("");

  // Import rows drawer
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");

  // Add / Edit column modal
  const [showColForm, setShowColForm] = useState(false);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [goalText, setGoalText] = useState("");
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [colLabel, setColLabel] = useState("");
  const [colKind, setColKind] = useState<ColumnKind>("ai_research");
  const [colOutputType, setColOutputType] = useState<ColumnOutputType>("text");
  const [colModelTier, setColModelTier] = useState<ModelTier>("fast");
  const [colSearchDepth, setColSearchDepth] =
    useState<SearchDepth>("site_and_web");
  const [colPrompt, setColPrompt] = useState("");
  const [colOutputFields, setColOutputFields] = useState<OutputFieldDef[]>([]);
  const [colCondColumnId, setColCondColumnId] = useState("");
  const [colCondOp, setColCondOp] = useState<ConditionOperator>("is_true");
  const [colCondVal, setColCondVal] = useState("");

  // Layer 1 Free Connector & Layer 3 78+ Vendor / Custom HTTP column state
  const [colConnectorId, setColConnectorId] = useState<FreeConnectorId>(
    "free_dns_deliverability",
  );
  const [colVendorMode, setColVendorMode] = useState<"catalog" | "inline_http">(
    "catalog",
  );
  const [colVendorCategory, setColVendorCategory] = useState<string>("all");
  const [colVendorId, setColVendorId] = useState<string>("pdl_company");
  const [colHttpMethod, setColHttpMethod] = useState<"GET" | "POST">("GET");
  const [colHttpUrl, setColHttpUrl] = useState("");
  const [colHttpPrimaryPath, setColHttpPrimaryPath] = useState("");
  const [colHttpBody, setColHttpBody] = useState("");
  const [colHttpHeadersJson, setColHttpHeadersJson] = useState("");
  const [colHttpSecretId, setColHttpSecretId] = useState("");
  const [customVendors, setCustomVendors] = useState<
    Array<{
      id: string;
      name: string;
      category: string;
      primaryPath: string;
      primaryOutputType: ColumnOutputType;
      defaultOutputFields: OutputFieldDef[];
    }>
  >([]);
  const [vendorStatusMap, setVendorStatusMap] = useState<
    Record<string, string>
  >({});

  // Row selection & campaign promotion
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [promoteClientId, setPromoteClientId] = useState("");
  const [lastPromotedClient, setLastPromotedClient] = useState("");

  // Evidence & Trace inspector
  const [inspected, setInspected] = useState<{
    row: ResearchRowRecord;
    col: ResearchColumn;
    cell: ResearchCell;
  } | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/research");
      const data = (await res.json()) as {
        tables?: ResearchTableSummary[];
        clients?: ClientMeta[];
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not load research tables.");
      const list = data.tables || [];
      const clientList = data.clients || [];
      setTables(list);
      setClients(clientList);
      setListLoaded(true);
      if (list.length > 0) {
        setSelectedId((prev) =>
          prev && list.some((t) => t.id === prev) ? prev : list[0].id,
        );
      } else {
        setSelectedId("");
        setTable(null);
      }
      setNewClientId((prev) =>
        prev && clientList.some((c) => c.id === prev)
          ? prev
          : (clientList[0]?.id ?? ""),
      );
      setPromoteClientId((prev) =>
        prev && clientList.some((c) => c.id === prev)
          ? prev
          : (clientList[0]?.id ?? ""),
      );
      adminFetch("/api/admin/vendors")
        .then(async (r) => {
          if (!r.ok) return;
          const vd = (await r.json()) as {
            catalog?: Array<{ id: string; status: string }>;
            customVendors?: Array<{
              id: string;
              name: string;
              category: string;
              primaryPath: string;
              primaryOutputType: ColumnOutputType;
              defaultOutputFields: OutputFieldDef[];
              status: string;
            }>;
          };
          const map: Record<string, string> = {};
          for (const item of vd.catalog || []) map[item.id] = item.status;
          for (const item of vd.customVendors || []) map[item.id] = item.status;
          setVendorStatusMap(map);
          setCustomVendors(vd.customVendors || []);
        })
        .catch(() => {});
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load research tables.",
        );
    }
  }, [expireSession]);

  const loadTable = useCallback(
    async (id: string) => {
      if (!id) return;
      try {
        const res = await adminFetch(
          `/api/admin/research/${encodeURIComponent(id)}`,
        );
        const data = (await res.json()) as {
          table?: ResearchTableDetail;
          error?: string;
        };
        if (!res.ok || !data.table)
          throw Error(data.error || "Could not load research table.");
        setTable(data.table);
        if (data.table.clientId) setPromoteClientId(data.table.clientId);
        // Keep inspector fresh if open
        setInspected((prev) => {
          if (!prev) return null;
          const freshRow = data.table!.rows.find((r) => r.id === prev.row.id);
          const freshCol = data.table!.columns.find(
            (c) => c.id === prev.col.id,
          );
          if (!freshRow || !freshCol) return null;
          return {
            row: freshRow,
            col: freshCol,
            cell: freshRow.cells[freshCol.id] || prev.cell,
          };
        });
      } catch (e) {
        setTable(null);
        if (e instanceof AdminUnauthorizedError) expireSession();
        else
          setError(
            e instanceof Error ? e.message : "Could not load research table.",
          );
      }
    },
    [expireSession],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!listLoaded) return;
    if (selectedId) {
      setSelectedRows(new Set());
      setInspected(null);
      void loadTable(selectedId);
    } else {
      setTable(null);
    }
  }, [listLoaded, selectedId, loadTable]);

  // Live poll while any row in active table is queued or running
  useEffect(() => {
    if (!table || table.activeRows === 0) return;
    const timer = setInterval(() => {
      void loadTable(table.id);
    }, 2500);
    return () => clearInterval(timer);
  }, [table, loadTable]);

  async function handleCreateTable(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await adminFetch("/api/admin/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          clientId: newClientId || undefined,
          useClientPreset: usePreset,
          seedSource: newClientId ? seedSource : "none",
          rowsText: newRowsText.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok || !data.table)
        throw Error(data.error || "Could not create research table.");
      setShowNewTable(false);
      setNewName("");
      setNewRowsText("");
      await loadList();
      setSelectedId(data.table.id);
      setTable(data.table);
      setMsg(
        `Created "${data.table.name}" with ${data.table.columnCount} columns and ${data.table.rowCount} rows.`,
      );
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Could not create table.");
    } finally {
      setBusy(false);
    }
  }

  async function handleImportRows(extraSeed?: "targets" | "dormant") {
    if (!table || !isAdmin) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            extraSeed ? { seedSource: extraSeed } : { addRowsText: importText },
          ),
        },
      );
      const data = (await res.json()) as {
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok || !data.table)
        throw Error(data.error || "Could not import rows.");
      const delta = data.table.rowCount - table.rowCount;
      setTable(data.table);
      setImportText("");
      setShowImport(false);
      setMsg(
        delta > 0
          ? `Added ${delta} new company row(s).`
          : "All imported domains were already in this table or invalid.",
      );
      await loadList();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  function openNewColumnForm() {
    setEditingColId(null);
    setGoalText("");
    setColLabel("");
    setColKind("ai_research");
    setColOutputType("text");
    setColModelTier("fast");
    setColSearchDepth("site_and_web");
    setColPrompt(
      "Research {{company}} ({{website}}) and summarize relevant capabilities or buying triggers.",
    );
    setColOutputFields([]);
    setColCondColumnId("");
    setColCondOp("is_true");
    setColCondVal("");
    setColConnectorId("free_dns_deliverability");
    setColVendorMode("catalog");
    setColVendorCategory("all");
    setColVendorId("pdl_company");
    setColHttpMethod("GET");
    setColHttpUrl("");
    setColHttpPrimaryPath("");
    setColHttpBody("");
    setColHttpHeadersJson("");
    setColHttpSecretId("");
    setShowColForm(true);
  }

  function openEditColumnForm(col: ResearchColumn) {
    setEditingColId(col.id);
    setGoalText("");
    setColLabel(col.label);
    setColKind(col.kind);
    setColOutputType(col.outputType);
    setColModelTier(col.modelTier);
    setColSearchDepth(col.searchDepth);
    setColPrompt(col.prompt);
    setColOutputFields(col.outputFields || []);
    setColCondColumnId(col.condition?.columnId || "");
    setColCondOp(col.condition?.operator || "is_true");
    setColCondVal(col.condition?.value || "");
    setColConnectorId(col.connectorId || "free_dns_deliverability");
    setColVendorMode(
      col.httpConfig && !col.vendorId ? "inline_http" : "catalog",
    );
    setColVendorId(col.vendorId || "pdl_company");
    setColHttpMethod(col.httpConfig?.method || "GET");
    setColHttpUrl(col.httpConfig?.urlTemplate || "");
    setColHttpPrimaryPath(col.httpConfig?.primaryPath || "");
    setColHttpBody(col.httpConfig?.bodyTemplate || "");
    setColHttpHeadersJson(col.httpConfig?.headersJson || "");
    setColHttpSecretId(col.httpConfig?.secretVendorId || "");
    setShowColForm(true);
  }

  async function handleGeneratePrompt() {
    if (!goalText.trim() || !isAdmin) return;
    setGeneratingPrompt(true);
    setError("");
    try {
      const res = await adminFetch("/api/admin/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_prompt",
          goal: goalText.trim(),
          clientId: table?.clientId || undefined,
        }),
      });
      const data = (await res.json()) as {
        draft?: PromptDraft;
        error?: string;
      };
      if (!res.ok || !data.draft)
        throw Error(data.error || "Could not generate prompt.");
      setColLabel(data.draft.label);
      setColOutputType(data.draft.outputType);
      setColModelTier(data.draft.modelTier);
      setColSearchDepth(data.draft.searchDepth);
      setColPrompt(data.draft.prompt);
      setColOutputFields(data.draft.outputFields || []);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Prompt generator error.");
    } finally {
      setGeneratingPrompt(false);
    }
  }

  async function handleSaveColumn(e: React.FormEvent) {
    e.preventDefault();
    if (!table || !isAdmin || !colLabel.trim()) return;
    setBusy(true);
    setError("");
    try {
      const baseColumns = table.columns.filter(
        (c) => c.kind !== "extracted_field",
      );
      const id =
        editingColId ||
        `${slugifyColumnKey(colLabel)}_${Math.random().toString(36).slice(2, 6)}`;
      const nextCol: ResearchColumn = {
        id,
        key: editingColId
          ? table.columns.find((c) => c.id === editingColId)?.key ||
            slugifyColumnKey(colLabel)
          : slugifyColumnKey(colLabel),
        label: colLabel.trim(),
        kind: colKind,
        outputType:
          colKind === "decision_maker" || colKind === "email_waterfall"
            ? "text"
            : colOutputType,
        options: [],
        modelTier: colModelTier,
        searchDepth: colSearchDepth,
        prompt:
          colPrompt.trim() ||
          (colKind === "free_connector" || colKind === "vendor_api"
            ? "Automated data connector lookup"
            : ""),
        outputFields:
          colKind === "ai_research" ||
          colKind === "free_connector" ||
          colKind === "vendor_api"
            ? colOutputFields.filter((f) => f.key.trim() && f.label.trim())
            : [],
        ...(colKind === "free_connector"
          ? { connectorId: colConnectorId }
          : {}),
        ...(colKind === "vendor_api" &&
        colVendorMode === "catalog" &&
        colVendorId
          ? { vendorId: colVendorId }
          : {}),
        ...(colKind === "vendor_api" &&
        colVendorMode === "inline_http" &&
        colHttpUrl.trim()
          ? {
              httpConfig: {
                method: colHttpMethod,
                urlTemplate: colHttpUrl.trim(),
                headersJson: colHttpHeadersJson.trim(),
                bodyTemplate: colHttpBody.trim(),
                primaryPath: colHttpPrimaryPath.trim(),
                secretVendorId: colHttpSecretId.trim(),
              },
            }
          : {}),
        condition: colCondColumnId
          ? {
              columnId: colCondColumnId,
              operator: colCondOp,
              ...(colCondVal.trim() ? { value: colCondVal.trim() } : {}),
            }
          : null,
      };

      const updatedBase = editingColId
        ? baseColumns.map((c) => (c.id === editingColId ? nextCol : c))
        : [...baseColumns, nextCol];

      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ columns: updatedBase }),
        },
      );
      const data = (await res.json()) as {
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok || !data.table)
        throw Error(data.error || "Could not save column.");
      setTable(data.table);
      setShowColForm(false);
      setMsg(`Saved column "${nextCol.label}".`);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Could not save column.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteColumn(col: ResearchColumn) {
    if (!table || !isAdmin) return;
    if (
      !window.confirm(
        `Remove column "${col.label}"${col.outputFields?.length ? " and its fanned-out columns" : ""}?`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const updatedBase = table.columns.filter(
        (c) => c.kind !== "extracted_field" && c.id !== col.id,
      );
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ columns: updatedBase }),
        },
      );
      const data = (await res.json()) as {
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok || !data.table)
        throw Error(data.error || "Could not delete column.");
      setTable(data.table);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(e instanceof Error ? e.message : "Could not delete column.");
    } finally {
      setBusy(false);
    }
  }

  async function runAction(
    mode: "test_3" | "all_pending" | "selected" | "column" | "single_cell",
    extra?: { columnId?: string; rowIds?: string[] },
  ) {
    if (!table || !isAdmin) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "run", mode, ...extra }),
        },
      );
      const data = (await res.json()) as {
        queuedRows?: number;
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not queue Marvoz AI run.");
      if (data.table) setTable(data.table);
      setMsg(
        data.queuedRows
          ? `Queued ${data.queuedRows} row(s) — live progress updates automatically.`
          : "All matching rows are already completed.",
      );
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Run failed.");
    } finally {
      setBusy(false);
    }
  }

  async function stopRun() {
    if (!table || !isAdmin) return;
    setBusy(true);
    setError("");
    try {
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "stop" }),
        },
      );
      const data = (await res.json()) as {
        stopped?: number;
        table?: ResearchTableDetail;
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not stop run.");
      if (data.table) setTable(data.table);
      setMsg(`Stopped ${data.stopped ?? 0} queued row(s).`);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Could not stop run.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePromoteRows(targetClientId: string) {
    if (!table || selectedRows.size === 0 || !targetClientId) return;
    setBusy(true);
    setError("");
    setMsg("");
    setLastPromotedClient("");
    try {
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "promote_to_campaign",
            clientId: targetClientId,
            rowIds: Array.from(selectedRows),
          }),
        },
      );
      const data = (await res.json()) as {
        addedCount?: number;
        skippedDuplicates?: number;
        skippedExcluded?: number;
        error?: string;
      };
      if (!res.ok)
        throw Error(data.error || "Could not push rows to campaign.");
      setLastPromotedClient(targetClientId);
      setMsg(
        `Pushed ${data.addedCount ?? 0} account(s) to campaign "${targetClientId}"${data.skippedDuplicates ? ` · skipped ${data.skippedDuplicates} duplicate(s)` : ""}${data.skippedExcluded ? ` · blocked ${data.skippedExcluded} client exclusion(s)` : ""}.`,
      );
      setSelectedRows(new Set());
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Promotion failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTable() {
    if (!table || !isAdmin) return;
    if (!window.confirm(`Delete research table "${table.name}" and all rows?`))
      return;
    setBusy(true);
    try {
      const res = await adminFetch(
        `/api/admin/research/${encodeURIComponent(table.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw Error("Could not delete table.");
      setMsg(`Deleted "${table.name}".`);
      setSelectedId("");
      setTable(null);
      await loadList();
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  function selectAllQualified() {
    if (!table) return;
    const boolCol =
      table.columns.find((c) => c.outputType === "boolean") || table.columns[0];
    if (!boolCol) return;
    const matching = new Set(
      table.rows
        .filter((r) => {
          const cell = r.cells[boolCol.id];
          return (
            cell?.status === "done" &&
            (cell.value === true ||
              /^(true|yes)$/i.test(cell.displayValue.trim()))
          );
        })
        .map((r) => r.id),
    );
    setSelectedRows(matching);
  }

  function exportCsv() {
    if (!table) return;
    const headers = [
      "Company",
      "Website",
      "Domain",
      ...table.columns.flatMap((c) => [c.label, `${c.label} Source`]),
    ];
    const lines = [headers.map(csvEscape).join(",")];
    for (const r of table.rows) {
      const vals = [
        r.company,
        r.website,
        r.domain,
        ...table.columns.flatMap((c) => {
          const cell = r.cells[c.id];
          return [cell?.displayValue || "", cell?.citations?.[0]?.url || ""];
        }),
      ];
      lines.push(vals.map(csvEscape).join(","));
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugifyColumnKey(table.name)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onUploadRowsFile(
    e: React.ChangeEvent<HTMLInputElement>,
    target: "new" | "import",
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (target === "new") setNewRowsText(text);
    else setImportText(text);
    e.target.value = "";
  }

  return (
    <div className="sales space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="kicker">Powered by Marvoz AI</div>
          <h2>AI Research Tables</h2>
        </div>
        <div className="row">
          {!isAdmin && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-900">
              Manager View · Read &amp; Promote Only (Runs managed by Admin)
            </span>
          )}
          {isAdmin && (
            <button
              type="button"
              className="gtm-btn primary"
              onClick={() => setShowNewTable((v) => !v)}
            >
              <Plus className="h-3.5 w-3.5" /> New Research Table
            </button>
          )}
          <button
            type="button"
            className="gtm-btn"
            onClick={() => {
              void loadList();
              if (table) void loadTable(table.id);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {msg && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-950"
        >
          <span>{msg}</span>
          <div className="row">
            {lastPromotedClient && (
              <Link
                href={`${basePath}/campaigns?client=${encodeURIComponent(lastPromotedClient)}`}
                className="gtm-btn primary"
              >
                Open {lastPromotedClient} campaign →
              </Link>
            )}
            <button
              type="button"
              className="gtm-btn"
              onClick={() => setMsg("")}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showNewTable && isAdmin && (
        <form
          onSubmit={handleCreateTable}
          className="sheet space-y-4 border-2 border-[#143D32]/20"
        >
          <div className="row justify-between">
            <h3>Create Marvoz AI Research Table</h3>
            <button
              type="button"
              className="gtm-btn"
              onClick={() => setShowNewTable(false)}
            >
              <X className="h-3.5 w-3.5" /> Close
            </button>
          </div>
          <div className="fields">
            <label>
              Table name *
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. CAPUF US IoT Gateways Q1"
              />
            </label>
            <label>
              Link Client Campaign Preset (optional)
              <select
                value={newClientId}
                onChange={(e) => setNewClientId(e.target.value)}
              >
                <option value="">None — generic B2B starter columns</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>
            {newClientId && (
              <label>
                Initial rows from campaign
                <select
                  value={seedSource}
                  onChange={(e) =>
                    setSeedSource(
                      e.target.value as "none" | "targets" | "dormant",
                    )
                  }
                >
                  <option value="targets">Pull existing Target accounts</option>
                  <option value="dormant">
                    Pull Dormant Leads from onboarding
                  </option>
                  <option value="none">None — paste CSV/domains below</option>
                </select>
              </label>
            )}
          </div>
          {newClientId && (
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={usePreset}
                onChange={(e) => setUsePreset(e.target.checked)}
              />
              Auto-build 6-column Marvoz AI waterfall from client brief (1-run
              ICP Fit + Product Match + Signal fan-out → LinkedIn Decision-Maker
              → Work Email Waterfall → Deep Outreach Angle)
            </label>
          )}
          <div className="space-y-1.5">
            <div className="row justify-between">
              <span className="text-xs font-semibold">
                Additional domains or CSV/TSV rows (optional)
              </span>
              <label className="gtm-btn cursor-pointer text-xs">
                <Upload className="h-3 w-3" /> Upload CSV
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="sr-only"
                  onChange={(e) => void onUploadRowsFile(e, "new")}
                />
              </label>
            </div>
            <textarea
              rows={3}
              value={newRowsText}
              onChange={(e) => setNewRowsText(e.target.value)}
              placeholder={
                "Company,Website\nMonnit,https://monnit.com\nSwift Sensors,swiftsensors.com"
              }
            />
          </div>
          <button type="submit" disabled={busy} className="gtm-btn primary">
            <Sparkles className="h-3.5 w-3.5" />
            {busy ? "Creating…" : "Create Research Table"}
          </button>
        </form>
      )}

      {/* Table Switcher & Run Bar */}
      {!tables ? (
        <p>Loading research tables…</p>
      ) : tables.length === 0 ? (
        <section className="sheet space-y-2 py-8 text-center">
          <h3>No AI Research tables yet</h3>
          <p>
            {isAdmin
              ? 'Click "New Research Table" above to launch your first Marvoz AI waterfall.'
              : "No AI Research tables are available for your assigned clients yet. Ask an Admin to create and run one first."}
          </p>
        </section>
      ) : (
        <>
          <section className="sheet space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Select research table"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="rounded-xl border border-[#DCD9CF] bg-white px-3 py-1.5 text-sm font-semibold"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.rowCount} rows)
                    </option>
                  ))}
                </select>
                {table?.clientId && (
                  <span className="rounded-full border border-[#6E9B87]/40 bg-[#143D32]/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#143D32]">
                    Preset: {table.clientId}
                  </span>
                )}
                {table && (
                  <span className="font-mono text-xs text-[#555E5B]">
                    {table.doneRows}/{table.rowCount} rows ·{" "}
                    {table.activeRows > 0 && (
                      <span className="font-semibold text-amber-700">
                        {table.activeRows} running ·{" "}
                      </span>
                    )}
                    ${table.totalCostUsd.toFixed(4)} est. (
                    {table.totalTokens.toLocaleString()} tok)
                  </span>
                )}
              </div>

              {table && (
                <div className="row flex-wrap">
                  <button type="button" className="gtm-btn" onClick={exportCsv}>
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        className="gtm-btn"
                        onClick={() => setShowImport((v) => !v)}
                      >
                        <Upload className="h-3.5 w-3.5" /> Import rows
                      </button>
                      <button
                        type="button"
                        className="gtm-btn"
                        onClick={openNewColumnForm}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add AI column
                      </button>
                      <button
                        type="button"
                        disabled={busy || table.rowCount === 0}
                        className="gtm-btn"
                        title="Run up to 3 uncompleted rows to verify prompt quality before running the whole list"
                        onClick={() => void runAction("test_3")}
                      >
                        <FlaskConical className="h-3.5 w-3.5 text-[#143D32]" />{" "}
                        Test 3 rows
                      </button>
                      <button
                        type="button"
                        disabled={busy || table.rowCount === 0}
                        className="gtm-btn primary"
                        onClick={() => void runAction("all_pending")}
                      >
                        <Play className="h-3.5 w-3.5" /> Run pending
                      </button>
                      {table.activeRows > 0 && (
                        <button
                          type="button"
                          className="gtm-btn text-red-700"
                          onClick={() => void stopRun()}
                        >
                          <Square className="h-3 w-3" /> Stop
                        </button>
                      )}
                      <button
                        type="button"
                        className="gtm-btn text-red-700"
                        title="Delete table"
                        onClick={() => void handleDeleteTable()}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {showImport && isAdmin && table && (
              <div className="space-y-2.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-3.5">
                <div className="row justify-between">
                  <strong className="text-xs text-[#143D32]">
                    Import target companies (deduplicated by domain)
                  </strong>
                  <div className="row">
                    {table.clientId && (
                      <>
                        <button
                          type="button"
                          className="gtm-btn text-xs"
                          onClick={() => void handleImportRows("targets")}
                        >
                          + From {table.clientId} targets
                        </button>
                        <button
                          type="button"
                          className="gtm-btn text-xs"
                          onClick={() => void handleImportRows("dormant")}
                        >
                          + From dormant leads
                        </button>
                      </>
                    )}
                    <label className="gtm-btn cursor-pointer text-xs">
                      <Upload className="h-3 w-3" /> Upload CSV
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt"
                        className="sr-only"
                        onChange={(e) => void onUploadRowsFile(e, "import")}
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={
                    "Company,Website\nAcme Sensors,acme.example\nBeta Controls,https://betacontrols.example"
                  }
                />
                <div className="row">
                  <button
                    type="button"
                    disabled={busy || !importText.trim()}
                    onClick={() => void handleImportRows()}
                    className="gtm-btn primary text-xs"
                  >
                    Import pasted rows
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImport(false)}
                    className="gtm-btn text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Add / Edit AI Column Form with #1 Multi-Field Fan-out, #2 Prompt Generator, #3 Fast/Deep Tier */}
            {showColForm && isAdmin && table && (
              <form
                onSubmit={handleSaveColumn}
                className="space-y-3 rounded-xl border-2 border-[#143D32]/25 bg-[#F5F4F0]/50 p-4"
              >
                <div className="row justify-between">
                  <strong className="text-sm text-[#143D32]">
                    {editingColId ? "Edit AI Column" : "Add Marvoz AI Column"}
                  </strong>
                  <button
                    type="button"
                    className="gtm-btn"
                    onClick={() => setShowColForm(false)}
                  >
                    <X className="h-3.5 w-3.5" /> Close
                  </button>
                </div>

                {/* Feature #2: AI Prompt Generator */}
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[#DCD9CF] bg-white p-3">
                  <label className="min-w-[240px] flex-1 text-xs font-semibold">
                    ✨ Help me write prompt (describe your research goal)
                    <input
                      value={goalText}
                      onChange={(e) => setGoalText(e.target.value)}
                      placeholder="e.g. Check if they build industrial IoT gateways and outsource PCB test fixtures"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={generatingPrompt || goalText.trim().length < 3}
                    onClick={() => void handleGeneratePrompt()}
                    className="gtm-btn primary text-xs"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {generatingPrompt
                      ? "Generating…"
                      : "Generate prompt & fields"}
                  </button>
                </div>

                <div className="fields">
                  <label>
                    Column label *
                    <input
                      required
                      value={colLabel}
                      onChange={(e) => setColLabel(e.target.value)}
                      placeholder="e.g. PCB Test Fit"
                    />
                  </label>
                  <label>
                    Column kind
                    <select
                      value={colKind}
                      onChange={(e) => {
                        const k = e.target.value as ColumnKind;
                        setColKind(k);
                        if (k === "free_connector") {
                          const def = FREE_PUBLIC_CONNECTORS.find(
                            (f) => f.id === colConnectorId,
                          );
                          if (def) {
                            setColLabel(def.shortName);
                            setColOutputType(def.primaryOutputType);
                            setColOutputFields(def.defaultOutputFields);
                          }
                        } else if (
                          k === "vendor_api" &&
                          colVendorMode === "catalog"
                        ) {
                          const v = VENDOR_CATALOG.find(
                            (item) => item.id === colVendorId,
                          );
                          if (v) {
                            setColLabel(v.name);
                            setColOutputType(v.primaryOutputType);
                            setColOutputFields(v.defaultOutputFields);
                          }
                        }
                      }}
                    >
                      <option value="ai_research">AI Web Research</option>
                      <option value="free_connector">
                        $0 Public Data Connector (DNS / ATS Jobs / Signals)
                      </option>
                      <option value="vendor_api">
                        75+ Data Vendor / Custom HTTP API
                      </option>
                      <option value="decision_maker">
                        Decision-Maker &amp; LinkedIn
                      </option>
                      <option value="email_waterfall">
                        Work Email Waterfall (Multi-Vendor)
                      </option>
                    </select>
                  </label>
                  {colKind === "ai_research" && (
                    <label>
                      Primary output type
                      <select
                        value={colOutputType}
                        onChange={(e) =>
                          setColOutputType(e.target.value as ColumnOutputType)
                        }
                      >
                        <option value="boolean">Yes / No (boolean)</option>
                        <option value="text">Text / Paragraph</option>
                        <option value="number">Number</option>
                        <option value="url">URL</option>
                      </select>
                    </label>
                  )}
                  <label>
                    Model tier (#3 Cost vs. Reasoning)
                    <select
                      value={colModelTier}
                      onChange={(e) =>
                        setColModelTier(e.target.value as ModelTier)
                      }
                    >
                      <option value="fast">
                        ⚡ Fast (Flash-Lite — low cost screening)
                      </option>
                      <option value="deep">
                        🧠 Deep (Pro — technical synthesis &amp; copy)
                      </option>
                    </select>
                  </label>
                  <label>
                    Crawl &amp; search scope
                    <select
                      value={colSearchDepth}
                      onChange={(e) =>
                        setColSearchDepth(e.target.value as SearchDepth)
                      }
                    >
                      <option value="site_and_web">
                        Site + Web search (recommended)
                      </option>
                      <option value="site_only">
                        Website &amp; subpages only
                      </option>
                      <option value="deep_agent">
                        Deep Agent (3 subpages + web)
                      </option>
                    </select>
                  </label>
                </div>

                {colKind === "free_connector" && (
                  <div className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-3 text-xs">
                    <label className="block font-semibold">
                      Select $0 Public Data Connector
                      <select
                        value={colConnectorId}
                        onChange={(e) => {
                          const cid = e.target.value as FreeConnectorId;
                          setColConnectorId(cid);
                          const def = FREE_PUBLIC_CONNECTORS.find(
                            (f) => f.id === cid,
                          );
                          if (def) {
                            setColLabel(def.shortName);
                            setColOutputType(def.primaryOutputType);
                            setColOutputFields(def.defaultOutputFields);
                          }
                        }}
                      >
                        {FREE_PUBLIC_CONNECTORS.map((fc) => (
                          <option key={fc.id} value={fc.id}>
                            {fc.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="text-[11px] text-[#555E5B]">
                      {
                        FREE_PUBLIC_CONNECTORS.find(
                          (f) => f.id === colConnectorId,
                        )?.description
                      }
                    </p>
                  </div>
                )}

                {colKind === "vendor_api" && (
                  <div className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="row">
                        <button
                          type="button"
                          className={`gtm-btn text-xs ${colVendorMode === "catalog" ? "primary" : ""}`}
                          onClick={() => setColVendorMode("catalog")}
                        >
                          78+ Data Vendor Presets
                        </button>
                        <button
                          type="button"
                          className={`gtm-btn text-xs ${colVendorMode === "inline_http" ? "primary" : ""}`}
                          onClick={() => setColVendorMode("inline_http")}
                        >
                          Custom HTTP API Endpoint
                        </button>
                      </div>
                      <Link
                        href={`${basePath}/vendors`}
                        className="text-[11px] font-semibold text-[#143D32] underline"
                      >
                        Configure vendor keys →
                      </Link>
                    </div>

                    {colVendorMode === "catalog" ? (
                      <div className="fields">
                        <label>
                          Filter Category
                          <select
                            value={colVendorCategory}
                            onChange={(e) =>
                              setColVendorCategory(e.target.value)
                            }
                          >
                            <option value="all">All Categories (78+)</option>
                            {vendorCategories.map((c) => (
                              <option key={c} value={c}>
                                {VENDOR_CATEGORY_LABELS[c]}
                              </option>
                            ))}
                            {customVendors.length > 0 && (
                              <option value="custom">
                                Registered Custom Vendors (
                                {customVendors.length})
                              </option>
                            )}
                          </select>
                        </label>
                        <label>
                          Data Vendor *
                          <select
                            value={colVendorId}
                            onChange={(e) => {
                              const vid = e.target.value;
                              setColVendorId(vid);
                              const builtin = VENDOR_CATALOG.find(
                                (v) => v.id === vid,
                              );
                              const custom = customVendors.find(
                                (v) => v.id === vid,
                              );
                              const picked = builtin || custom;
                              if (picked) {
                                setColLabel(picked.name);
                                setColOutputType(picked.primaryOutputType);
                                setColOutputFields(picked.defaultOutputFields);
                              }
                            }}
                          >
                            {(colVendorCategory === "custom"
                              ? []
                              : VENDOR_CATALOG.filter(
                                  (v) =>
                                    colVendorCategory === "all" ||
                                    v.category === colVendorCategory,
                                )
                            ).map((v) => {
                              const st = vendorStatusMap[v.id];
                              const readyTag =
                                st === "encrypted" ||
                                st === "environment" ||
                                v.auth.placement === "none"
                                  ? "✓ Ready"
                                  : "Key needed";
                              return (
                                <option key={v.id} value={v.id}>
                                  {v.name} [{readyTag}]
                                </option>
                              );
                            })}
                            {(colVendorCategory === "all" ||
                              colVendorCategory === "custom") &&
                              customVendors.map((cv) => (
                                <option key={cv.id} value={cv.id}>
                                  [Custom] {cv.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="fields">
                          <label>
                            Method
                            <select
                              value={colHttpMethod}
                              onChange={(e) =>
                                setColHttpMethod(
                                  e.target.value as "GET" | "POST",
                                )
                              }
                            >
                              <option value="GET">GET</option>
                              <option value="POST">POST (JSON)</option>
                            </select>
                          </label>
                          <label>
                            HTTPS URL Template *
                            <input
                              required={colVendorMode === "inline_http"}
                              value={colHttpUrl}
                              onChange={(e) => setColHttpUrl(e.target.value)}
                              placeholder="https://api.example.com/enrich?domain={{domain}}"
                            />
                          </label>
                          <label>
                            Primary JSON Dot-Path
                            <input
                              value={colHttpPrimaryPath}
                              onChange={(e) =>
                                setColHttpPrimaryPath(e.target.value)
                              }
                              placeholder="data.company.industry"
                            />
                          </label>
                          <label>
                            Stored Vault Secret ID (optional)
                            <input
                              value={colHttpSecretId}
                              onChange={(e) =>
                                setColHttpSecretId(e.target.value)
                              }
                              placeholder="e.g. pdl_company or custom_..."
                            />
                          </label>
                        </div>
                        <label className="block font-semibold">
                          Headers JSON (use {"{{secret}}"} for vault key,
                          optional)
                          <input
                            value={colHttpHeadersJson}
                            onChange={(e) =>
                              setColHttpHeadersJson(e.target.value)
                            }
                            placeholder='{"Authorization":"Bearer {{secret}}"}'
                          />
                        </label>
                        {colHttpMethod === "POST" && (
                          <label className="block font-semibold">
                            JSON Body Template
                            <textarea
                              rows={2}
                              value={colHttpBody}
                              onChange={(e) => setColHttpBody(e.target.value)}
                              placeholder='{"domain":"{{domain}}","company":"{{company}}"}'
                            />
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {colKind === "ai_research" || colKind === "decision_maker" ? (
                  <label className="block text-xs font-semibold">
                    Research prompt template
                    <textarea
                      rows={3}
                      value={colPrompt}
                      onChange={(e) => setColPrompt(e.target.value)}
                      placeholder="Use {{company}}, {{website}}, {{domain}}, {{client_offer}}, {{col:icp_fit}}"
                    />
                  </label>
                ) : null}

                {/* Feature #1: 1-Run Multi-Field Fan-Out Builder */}
                {(colKind === "ai_research" ||
                  colKind === "free_connector" ||
                  colKind === "vendor_api") && (
                  <div className="space-y-2 rounded-xl border border-[#DCD9CF] bg-white p-3">
                    <div className="row justify-between">
                      <span className="text-xs font-semibold text-[#143D32]">
                        Multi-Field 1-Run Fan-Out ({colOutputFields.length}/6
                        extra columns)
                      </span>
                      {colOutputFields.length < 6 && (
                        <button
                          type="button"
                          className="gtm-btn text-xs"
                          onClick={() =>
                            setColOutputFields((prev) => [
                              ...prev,
                              {
                                key: `field_${prev.length + 1}`,
                                label: "Extracted Detail",
                                outputType: "text",
                              },
                            ])
                          }
                        >
                          <Plus className="h-3 w-3" /> Add extra extracted
                          column
                        </button>
                      )}
                    </div>
                    {colOutputFields.map((f, idx) => (
                      <div
                        key={idx}
                        className={`grid gap-2 items-center ${colKind === "vendor_api" ? "sm:grid-cols-[0.9fr_1fr_1fr_0.7fr_auto]" : "sm:grid-cols-[1fr_1.2fr_0.8fr_auto]"}`}
                      >
                        <input
                          value={f.key}
                          onChange={(e) =>
                            setColOutputFields((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      key: slugifyColumnKey(e.target.value),
                                    }
                                  : item,
                              ),
                            )
                          }
                          placeholder="field_key"
                        />
                        <input
                          value={f.label}
                          onChange={(e) =>
                            setColOutputFields((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, label: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Companion column header"
                        />
                        {colKind === "vendor_api" && (
                          <input
                            value={f.path || ""}
                            onChange={(e) =>
                              setColOutputFields((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, path: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            placeholder="JSON dot path (e.g. data.employees)"
                          />
                        )}
                        <select
                          value={f.outputType}
                          onChange={(e) =>
                            setColOutputFields((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      outputType: e.target
                                        .value as OutputFieldDef["outputType"],
                                    }
                                  : item,
                              ),
                            )
                          }
                        >
                          <option value="text">Text</option>
                          <option value="boolean">Yes/No</option>
                          <option value="number">Number</option>
                          <option value="url">URL</option>
                        </select>
                        <button
                          type="button"
                          className="gtm-btn text-red-700"
                          onClick={() =>
                            setColOutputFields((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Conditional Waterfall Gate */}
                <div className="fields rounded-xl border border-[#DCD9CF] bg-white p-3">
                  <label>
                    Waterfall condition — Only run if column
                    <select
                      value={colCondColumnId}
                      onChange={(e) => setColCondColumnId(e.target.value)}
                    >
                      <option value="">Always run (no gate)</option>
                      {table.columns
                        .filter((c) => c.id !== editingColId)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  {colCondColumnId && (
                    <>
                      <label>
                        Matches condition
                        <select
                          value={colCondOp}
                          onChange={(e) =>
                            setColCondOp(e.target.value as ConditionOperator)
                          }
                        >
                          <option value="is_true">Is Yes / True</option>
                          <option value="is_false">Is No / False</option>
                          <option value="not_empty">Is not empty</option>
                          <option value="contains">Contains text</option>
                          <option value="equals">Equals value</option>
                        </select>
                      </label>
                      {(colCondOp === "contains" || colCondOp === "equals") && (
                        <label>
                          Match text
                          <input
                            value={colCondVal}
                            onChange={(e) => setColCondVal(e.target.value)}
                            placeholder="Expected value..."
                          />
                        </label>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="gtm-btn primary"
                >
                  Save column
                </button>
              </form>
            )}

            {/* Promotion Action Toolbar (Available to BOTH Admin & Manager) */}
            {table && table.rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/60 px-3.5 py-2.5 text-xs">
                <div className="row flex-wrap">
                  <button
                    type="button"
                    className="gtm-btn"
                    onClick={selectAllQualified}
                  >
                    <Check className="h-3 w-3 text-emerald-700" /> Select
                    qualified (Yes)
                  </button>
                  {selectedRows.size > 0 && (
                    <button
                      type="button"
                      className="gtm-btn"
                      onClick={() => setSelectedRows(new Set())}
                    >
                      Clear ({selectedRows.size})
                    </button>
                  )}
                  <span className="font-mono text-[#555E5B]">
                    Click any cell for verified quotes, URLs &amp; trace
                  </span>
                </div>
                <div className="row">
                  {(() => {
                    const promoteTargets =
                      !isAdmin && table.clientId
                        ? clients.filter((c) => c.id === table.clientId)
                        : clients;
                    const effectiveTarget =
                      promoteTargets.some((c) => c.id === promoteClientId)
                        ? promoteClientId
                        : (promoteTargets[0]?.id ?? "");
                    return (
                      <>
                        <select
                          aria-label="Target client campaign"
                          value={effectiveTarget}
                          disabled={
                            promoteTargets.length === 0 ||
                            (!isAdmin && Boolean(table.clientId))
                          }
                          onChange={(e) => setPromoteClientId(e.target.value)}
                          className="rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1 text-xs font-medium"
                        >
                          {promoteTargets.length === 0 ? (
                            <option value="">No assigned client</option>
                          ) : (
                            promoteTargets.map((c) => (
                              <option key={c.id} value={c.id}>
                                Target: {c.name}
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={
                            busy || selectedRows.size === 0 || !effectiveTarget
                          }
                          onClick={() => void handlePromoteRows(effectiveTarget)}
                          className="gtm-btn primary"
                        >
                          <Send className="h-3.5 w-3.5" /> Push{" "}
                          {selectedRows.size} to Campaign
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}
          </section>

          {/* Main Marvoz AI Spreadsheet Grid */}
          {table && (
            <section className="sheet overflow-x-auto p-0">
              {table.rows.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#555E5B]">
                  No company rows yet. Import CSV/domains or seed from a Client
                  Campaign above.
                </div>
              ) : (
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCD9CF] bg-[#F5F4F0]">
                      <th className="sticky left-0 z-10 w-8 bg-[#F5F4F0] px-3 py-2.5">
                        <input
                          type="checkbox"
                          aria-label="Select all rows"
                          checked={
                            table.rows.length > 0 &&
                            selectedRows.size === table.rows.length
                          }
                          onChange={(e) =>
                            setSelectedRows(
                              e.target.checked
                                ? new Set(table.rows.map((r) => r.id))
                                : new Set(),
                            )
                          }
                        />
                      </th>
                      <th className="sticky left-8 z-10 min-w-[190px] border-r border-[#DCD9CF] bg-[#F5F4F0] px-3 py-2.5">
                        Company &amp; Domain
                      </th>
                      {table.columns.map((col) => (
                        <th
                          key={col.id}
                          className="min-w-[210px] max-w-[260px] border-r border-[#DCD9CF]/70 px-3 py-2 align-top"
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1 font-semibold text-[#181C1B]">
                                {col.kind === "decision_maker" ? (
                                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#143D32]" />
                                ) : col.kind === "email_waterfall" ? (
                                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#143D32]" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#143D32]" />
                                )}
                                <span className="truncate">{col.label}</span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[10px] font-normal text-[#555E5B]">
                                {col.kind === "extracted_field" ? (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
                                    1-run ($0)
                                  </span>
                                ) : (
                                  <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-[#DCD9CF]">
                                    {col.modelTier === "deep"
                                      ? "🧠 Deep"
                                      : "⚡ Fast"}
                                  </span>
                                )}
                                {col.condition && (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                                    If gate
                                  </span>
                                )}
                              </div>
                            </div>
                            {isAdmin && col.kind !== "extracted_field" && (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  title="Run this column"
                                  onClick={() =>
                                    void runAction("column", {
                                      columnId: col.id,
                                    })
                                  }
                                  className="rounded p-1 text-[#143D32] hover:bg-white"
                                >
                                  <Play className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Edit column"
                                  onClick={() => openEditColumnForm(col)}
                                  className="rounded p-1 text-[#555E5B] hover:bg-white"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete column"
                                  onClick={() => void handleDeleteColumn(col)}
                                  className="rounded p-1 text-red-700 hover:bg-white"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD9CF]">
                    {table.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-[#F5F4F0]/40">
                        <td className="sticky left-0 z-10 bg-white px-3 py-2.5">
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.company}`}
                            checked={selectedRows.has(row.id)}
                            onChange={(e) =>
                              setSelectedRows((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(row.id);
                                else next.delete(row.id);
                                return next;
                              })
                            }
                          />
                        </td>
                        <td className="sticky left-8 z-10 border-r border-[#DCD9CF] bg-white px-3 py-2.5">
                          <div className="font-semibold text-[#181C1B]">
                            {row.company}
                          </div>
                          <a
                            href={row.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-[#143D32] hover:underline"
                          >
                            {row.domain}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </td>
                        {table.columns.map((col) => {
                          const cell = row.cells[col.id];
                          const status = cell?.status || "idle";
                          return (
                            <td
                              key={col.id}
                              className="max-w-[260px] border-r border-[#DCD9CF]/60 px-3 py-2 align-top"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  cell && setInspected({ row, col, cell })
                                }
                                className="w-full text-left"
                              >
                                {status === "idle" ? (
                                  <span className="text-[11px] text-[#555E5B]/60">
                                    —
                                  </span>
                                ) : status === "queued" ||
                                  status === "running" ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    {status === "queued"
                                      ? "Queued"
                                      : "Researching…"}
                                  </span>
                                ) : status === "skipped" ? (
                                  <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                    Skipped
                                  </span>
                                ) : status === "error" ? (
                                  <span className="inline-block rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                    Error · view
                                  </span>
                                ) : col.outputType === "boolean" ? (
                                  <div className="space-y-1">
                                    <span
                                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                        cell.value === true
                                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                          : "border-slate-200 bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      {cell.displayValue || "No"}
                                    </span>
                                    {cell.citations.length > 0 && (
                                      <div className="font-mono text-[10px] text-[#555E5B]">
                                        {cell.citations.length} source(s) ·{" "}
                                        {cell.confidence}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="space-y-1">
                                    <div className="line-clamp-3 text-[#181C1B]">
                                      {cell.displayValue || "—"}
                                    </div>
                                    {cell.person?.linkedinUrl && (
                                      <div className="truncate font-mono text-[10px] text-[#143D32]">
                                        LinkedIn verified
                                      </div>
                                    )}
                                    {cell.citations.length > 0 && (
                                      <div className="font-mono text-[10px] text-[#555E5B]">
                                        {cell.citations.length} citation(s)
                                      </div>
                                    )}
                                  </div>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}

      {/* Cell Evidence & Trace Inspector Drawer */}
      {inspected && table && (
        <aside
          aria-label="Cell evidence and agent trace"
          className="sheet space-y-4 border-2 border-[#143D32]/25"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#DCD9CF] pb-3">
            <div>
              <div className="kicker">
                {inspected.row.company} ({inspected.row.domain})
              </div>
              <h3>{inspected.col.label}</h3>
            </div>
            <div className="row">
              {isAdmin && inspected.col.kind !== "extracted_field" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction("single_cell", {
                      columnId: inspected.col.id,
                      rowIds: [inspected.row.id],
                    })
                  }
                  className="gtm-btn text-xs"
                >
                  <RefreshCw className="h-3 w-3" /> Re-run cell
                </button>
              )}
              <button
                type="button"
                className="gtm-btn text-xs"
                onClick={() => setInspected(null)}
              >
                <X className="h-3.5 w-3.5" /> Close
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3 text-xs">
              <div className="font-semibold text-[#555E5B]">
                Extracted Result
              </div>
              <div className="mt-1 whitespace-pre-line font-medium text-[#181C1B]">
                {inspected.cell.displayValue || inspected.cell.status}
              </div>
              {inspected.cell.error && (
                <div className="mt-1.5 text-red-700">
                  {inspected.cell.error}
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2 font-mono text-[10px] text-[#555E5B]">
                <span>Confidence: {inspected.cell.confidence}</span>
                {inspected.cell.modelUsed && (
                  <span>· Engine: {inspected.cell.modelUsed}</span>
                )}
                <span>· ${inspected.cell.costUsd.toFixed(5)}</span>
              </div>
            </div>

            {inspected.cell.person && (
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3 text-xs">
                <div className="font-semibold text-[#555E5B]">
                  Contact &amp; Waterfall Card
                </div>
                <div className="mt-1 font-bold text-[#181C1B]">
                  {inspected.cell.person.fullName || "Company Contact"}
                </div>
                {inspected.cell.person.title && (
                  <div className="text-[#555E5B]">
                    {inspected.cell.person.title}
                  </div>
                )}
                {inspected.cell.person.linkedinUrl && (
                  <a
                    href={inspected.cell.person.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-[#143D32] underline"
                  >
                    {inspected.cell.person.linkedinUrl}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {inspected.cell.person.email && (
                  <div className="mt-1 font-mono text-[11px] text-[#181C1B]">
                    {inspected.cell.person.email} (
                    {inspected.cell.person.emailStatus} ·{" "}
                    {inspected.cell.person.provider})
                  </div>
                )}
              </div>
            )}
          </div>

          {inspected.cell.citations.length > 0 && (
            <div className="space-y-2 text-xs">
              <strong className="text-[#143D32]">
                Verified Source Citations ({inspected.cell.citations.length})
              </strong>
              {inspected.cell.citations.map((c, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#DCD9CF] bg-white p-2.5"
                >
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#143D32] underline"
                  >
                    {c.title}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  {c.quote && (
                    <p className="mt-1 text-[#555E5B]">“{c.quote}”</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {inspected.cell.trace.length > 0 && (
            <div className="space-y-1.5 text-xs">
              <strong>Agent Execution Trace</strong>
              <ul className="space-y-1">
                {inspected.cell.trace.map((st, idx) => (
                  <li
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#DCD9CF]/70 bg-white px-2.5 py-1.5"
                  >
                    <div>
                      <span className="rounded bg-[#143D32]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#143D32]">
                        {st.tool}
                      </span>{" "}
                      <span className="font-semibold">{st.step}:</span>{" "}
                      <span className="text-[#555E5B]">{st.detail}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#555E5B]">
                      {st.durationMs}ms
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
