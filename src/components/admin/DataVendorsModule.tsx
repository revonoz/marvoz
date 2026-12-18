"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import {
  VENDOR_CATEGORY_LABELS,
  vendorCategories,
  type FreePublicConnectorDef,
  type VendorCatalogEntry,
  type VendorCategory,
} from "@/lib/dataVendorsCatalog";

type VendorItem = VendorCatalogEntry & {
  status: string;
  isCustom: boolean;
};

type CustomVendorItem = {
  id: string;
  name: string;
  category: VendorCategory;
  description: string;
  method: "GET" | "POST";
  urlTemplate: string;
  auth:
    | { placement: "header"; name: string; prefix?: string }
    | { placement: "query"; name: string }
    | { placement: "body"; name: string }
    | { placement: "none" };
  bodyTemplate?: string;
  primaryPath: string;
  primaryOutputType: "boolean" | "text" | "number" | "url";
  estimatedUsdPerCall: number;
  status: string;
  isCustom: true;
};

type Snapshot = {
  freeConnectors: FreePublicConnectorDef[];
  catalog: VendorItem[];
  customVendors: CustomVendorItem[];
  waterfall: {
    emailFinderOrder: string[];
    emailVerifierOrder: string[];
    enableMxPrecheck: boolean;
  };
  configuredCount: number;
};

export function DataVendorsModule() {
  const { basePath, expireSession } = useAdminSession();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // Filters
  const [catFilter, setCatFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [onlyConfigured, setOnlyConfigured] = useState(false);

  // Per-vendor inline API key draft
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});

  // Custom vendor modal
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [cvName, setCvName] = useState("");
  const [cvCategory, setCvCategory] = useState<VendorCategory>(
    "company_firmographics",
  );
  const [cvMethod, setCvMethod] = useState<"GET" | "POST">("GET");
  const [cvUrl, setCvUrl] = useState("");
  const [cvAuthPlacement, setCvAuthPlacement] = useState<
    "header" | "query" | "none"
  >("header");
  const [cvAuthName, setCvAuthName] = useState("Authorization");
  const [cvAuthPrefix, setCvAuthPrefix] = useState("Bearer ");
  const [cvBody, setCvBody] = useState("");
  const [cvPath, setCvPath] = useState("data.email");
  const [cvOutputType, setCvOutputType] = useState<
    "text" | "number" | "boolean" | "url"
  >("text");
  const [cvApiKey, setCvApiKey] = useState("");

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/vendors");
      const data = (await res.json()) as Snapshot & { error?: string };
      if (!res.ok) throw Error(data.error || "Could not load data vendors.");
      setSnap(data);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load data vendors.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  async function postAction(payload: Record<string, unknown>, notice: string) {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await adminFetch("/api/admin/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        snapshot?: Snapshot;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Vendor operation failed.");
      if (data.snapshot) setSnap(data.snapshot);
      setMsg(data.message || notice);
      return true;
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(e instanceof Error ? e.message : "Vendor operation failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveVendorSecret(vendorId: string, testBeforeSave = false) {
    const key = (draftKeys[vendorId] || "").trim();
    if (!key) {
      setError("Paste an API key first.");
      return;
    }
    const ok = await postAction(
      { action: "save_key", vendorId, apiKey: key, testBeforeSave },
      "Encrypted API key saved in Marvoz Vault.",
    );
    if (ok) setDraftKeys((prev) => ({ ...prev, [vendorId]: "" }));
  }

  async function testVendorSecret(vendorId: string) {
    const draft = (draftKeys[vendorId] || "").trim();
    await postAction(
      {
        action: "test_key",
        vendorId,
        ...(draft ? { apiKey: draft } : {}),
      },
      "Connection check succeeded.",
    );
  }

  async function removeVendorSecret(vendorId: string, label: string) {
    if (!window.confirm(`Remove stored key for ${label}?`)) return;
    await postAction(
      { action: "remove_key", vendorId },
      `Removed key for ${label}.`,
    );
  }

  function moveOrderItem(
    listKey: "emailFinderOrder" | "emailVerifierOrder",
    idx: number,
    dir: -1 | 1,
  ) {
    if (!snap) return;
    const arr = [...snap.waterfall[listKey]];
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    setSnap({
      ...snap,
      waterfall: { ...snap.waterfall, [listKey]: arr },
    });
  }

  async function handleSaveCustomVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!cvName.trim() || !cvUrl.trim() || !cvPath.trim()) return;
    const slug = cvName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 28);
    const id = `custom_${slug || "vendor"}_${Date.now().toString(36).slice(-4)}`;
    const auth =
      cvAuthPlacement === "none"
        ? { placement: "none" as const }
        : cvAuthPlacement === "query"
          ? {
              placement: "query" as const,
              name: cvAuthName.trim() || "api_key",
            }
          : {
              placement: "header" as const,
              name: cvAuthName.trim() || "Authorization",
              ...(cvAuthPrefix ? { prefix: cvAuthPrefix } : {}),
            };
    const ok = await postAction(
      {
        action: "save_custom_vendor",
        vendor: {
          id,
          name: cvName.trim(),
          category: cvCategory,
          description: `Custom HTTP endpoint (${cvMethod})`,
          method: cvMethod,
          urlTemplate: cvUrl.trim(),
          auth,
          bodyTemplate: cvBody.trim(),
          primaryPath: cvPath.trim(),
          primaryOutputType: cvOutputType,
          estimatedUsdPerCall: 0,
          defaultOutputFields: [],
        },
        ...(cvApiKey.trim() ? { apiKey: cvApiKey.trim() } : {}),
      },
      `Saved custom vendor "${cvName.trim()}".`,
    );
    if (ok) {
      setShowCustomForm(false);
      setCvName("");
      setCvUrl("");
      setCvBody("");
      setCvApiKey("");
    }
  }

  const vendorNameById = useMemo(() => {
    const map = new Map<string, { name: string; status: string }>();
    for (const v of snap?.catalog || []) {
      map.set(v.id, { name: v.name, status: v.status });
    }
    for (const cv of snap?.customVendors || []) {
      map.set(cv.id, { name: cv.name, status: cv.status });
    }
    return map;
  }, [snap]);

  const filteredCatalog = useMemo(() => {
    if (!snap) return [];
    const q = query.trim().toLowerCase();
    return snap.catalog.filter((v) => {
      if (catFilter === "custom") return false;
      if (catFilter !== "all" && v.category !== catFilter) return false;
      if (
        onlyConfigured &&
        v.status !== "encrypted" &&
        v.status !== "environment"
      )
        return false;
      if (
        q &&
        !`${v.name} ${v.id} ${v.description}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [snap, catFilter, query, onlyConfigured]);

  return (
    <div className="sales space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="kicker">Powered by Marvoz AI</div>
          <h2>Data Vendors &amp; Waterfalls (78+ Integrations)</h2>
        </div>
        <div className="row">
          <Link href={`${basePath}/research`} className="gtm-btn">
            <Sparkles className="h-3.5 w-3.5" /> Open AI Research Tables
          </Link>
          <button
            type="button"
            className="gtm-btn primary"
            onClick={() => setShowCustomForm((v) => !v)}
          >
            <Plus className="h-3.5 w-3.5" /> Add Custom HTTP Vendor
          </button>
          <button
            type="button"
            className="gtm-btn"
            onClick={() => void loadSnapshot()}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {msg && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-950"
        >
          <span>{msg}</span>
          <button type="button" className="gtm-btn" onClick={() => setMsg("")}>
            Dismiss
          </button>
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

      {!snap ? (
        <p>Loading data vendor catalog…</p>
      ) : (
        <>
          {/* KPI Strip */}
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="sheet p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#555E5B]">
                Layer 1 · $0 Public Connectors
              </div>
              <div className="mt-1 text-2xl font-bold text-[#143D32]">
                {snap.freeConnectors.length} Always Ready
              </div>
              <p className="mt-1 text-xs text-[#555E5B]">
                Live MX/SPF/DMARC, Tech Stack &amp; Greenhouse/Lever jobs at $0
                cost.
              </p>
            </div>
            <div className="sheet p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#555E5B]">
                Layer 2 · Built-in Catalog
              </div>
              <div className="mt-1 text-2xl font-bold text-[#143D32]">
                {snap.catalog.length} Data Vendors
              </div>
              <p className="mt-1 text-xs text-[#555E5B]">
                Bring your own key across Email, Verification, Dials,
                Firmographics &amp; Signals.
              </p>
            </div>
            <div className="sheet p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#555E5B]">
                Active Vault Connections
              </div>
              <div className="mt-1 text-2xl font-bold text-[#143D32]">
                {snap.configuredCount} Configured
              </div>
              <p className="mt-1 text-xs text-[#555E5B]">
                {snap.customVendors.length} Custom HTTP endpoint(s) registered.
                Encrypted via AES-256-GCM.
              </p>
            </div>
          </section>

          {/* Custom HTTP Vendor Registration Form */}
          {showCustomForm && (
            <form
              onSubmit={handleSaveCustomVendor}
              className="sheet space-y-3 border-2 border-[#143D32]/25"
            >
              <div className="row justify-between">
                <h3>Register Custom HTTP Vendor Endpoint</h3>
                <button
                  type="button"
                  className="gtm-btn"
                  onClick={() => setShowCustomForm(false)}
                >
                  <X className="h-3.5 w-3.5" /> Close
                </button>
              </div>
              <p className="text-xs text-[#555E5B]">
                Supports template variables: <code>{"{{domain}}"}</code>,{" "}
                <code>{"{{company}}"}</code>, <code>{"{{first_name}}"}</code>,{" "}
                <code>{"{{last_name}}"}</code>, <code>{"{{email}}"}</code>,{" "}
                <code>{"{{linkedin_url}}"}</code>. Private IPs &amp; localhost
                are blocked by SSRF guard.
              </p>
              <div className="fields">
                <label>
                  Vendor name *
                  <input
                    required
                    value={cvName}
                    onChange={(e) => setCvName(e.target.value)}
                    placeholder="e.g. Internal Firmographics Proxy"
                  />
                </label>
                <label>
                  Category
                  <select
                    value={cvCategory}
                    onChange={(e) =>
                      setCvCategory(e.target.value as VendorCategory)
                    }
                  >
                    {vendorCategories.map((c) => (
                      <option key={c} value={c}>
                        {VENDOR_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  HTTP Method
                  <select
                    value={cvMethod}
                    onChange={(e) =>
                      setCvMethod(e.target.value as "GET" | "POST")
                    }
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST (JSON)</option>
                  </select>
                </label>
                <label>
                  HTTPS Endpoint URL Template *
                  <input
                    required
                    value={cvUrl}
                    onChange={(e) => setCvUrl(e.target.value)}
                    placeholder="https://api.vendor.com/v1/company?domain={{domain}}"
                  />
                </label>
                <label>
                  Auth Placement
                  <select
                    value={cvAuthPlacement}
                    onChange={(e) =>
                      setCvAuthPlacement(
                        e.target.value as "header" | "query" | "none",
                      )
                    }
                  >
                    <option value="header">HTTP Header</option>
                    <option value="query">URL Query Parameter</option>
                    <option value="none">No Key Required</option>
                  </select>
                </label>
                {cvAuthPlacement !== "none" && (
                  <label>
                    {cvAuthPlacement === "header"
                      ? "Header Name"
                      : "Query Param Name"}
                    <input
                      value={cvAuthName}
                      onChange={(e) => setCvAuthName(e.target.value)}
                      placeholder={
                        cvAuthPlacement === "header"
                          ? "Authorization"
                          : "api_key"
                      }
                    />
                  </label>
                )}
                {cvAuthPlacement === "header" && (
                  <label>
                    Header Value Prefix (optional)
                    <input
                      value={cvAuthPrefix}
                      onChange={(e) => setCvAuthPrefix(e.target.value)}
                      placeholder="Bearer "
                    />
                  </label>
                )}
                <label>
                  JSON Response Dot-Path *
                  <input
                    required
                    value={cvPath}
                    onChange={(e) => setCvPath(e.target.value)}
                    placeholder="data.company.industry"
                  />
                </label>
                <label>
                  Output Type
                  <select
                    value={cvOutputType}
                    onChange={(e) =>
                      setCvOutputType(
                        e.target.value as "text" | "number" | "boolean" | "url",
                      )
                    }
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="boolean">Boolean</option>
                    <option value="url">URL</option>
                  </select>
                </label>
                {cvAuthPlacement !== "none" && (
                  <label>
                    API Key (encrypted at rest, optional now)
                    <input
                      type="password"
                      value={cvApiKey}
                      onChange={(e) => setCvApiKey(e.target.value)}
                      placeholder="Paste secret token..."
                    />
                  </label>
                )}
              </div>
              {cvMethod === "POST" && (
                <label className="block text-xs font-semibold">
                  JSON Body Template
                  <textarea
                    rows={2}
                    value={cvBody}
                    onChange={(e) => setCvBody(e.target.value)}
                    placeholder='{"domain":"{{domain}}"}'
                  />
                </label>
              )}
              <button type="submit" disabled={busy} className="gtm-btn primary">
                Save Custom HTTP Vendor
              </button>
            </form>
          )}

          {/* Layer 1: $0 Connectors */}
          <section className="sheet space-y-3">
            <h3>Layer 1 · Native $0 Public Data Connectors (No Keys Needed)</h3>
            <div className="grid gap-3 md:grid-cols-3">
              {snap.freeConnectors.map((fc) => (
                <div
                  key={fc.id}
                  className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#143D32]">{fc.shortName}</strong>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-900">
                      $0 / Ready
                    </span>
                  </div>
                  <p className="mt-1.5 text-[#555E5B]">{fc.description}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {fc.defaultOutputFields.map((f) => (
                      <span
                        key={f.key}
                        className="rounded border border-[#DCD9CF] bg-white px-1.5 py-0.5 font-mono text-[10px]"
                      >
                        {f.label}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Layer 2: Multi-Vendor Email Waterfall Priority */}
          <section className="sheet space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3>
                  Layer 2 · Multi-Vendor Email Finder &amp; Verification
                  Waterfall
                </h3>
                <p className="text-xs text-[#555E5B]">
                  Work Email Waterfall columns automatically try configured
                  finders in priority order, stopping at the first verified
                  email ($0 spent on unconfigured or downstream vendors).
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                className="gtm-btn primary"
                onClick={() =>
                  void postAction(
                    { action: "save_waterfall", waterfall: snap.waterfall },
                    "Saved waterfall execution order.",
                  )
                }
              >
                Save Waterfall Priority
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={snap.waterfall.enableMxPrecheck}
                onChange={(e) =>
                  setSnap({
                    ...snap,
                    waterfall: {
                      ...snap.waterfall,
                      enableMxPrecheck: e.target.checked,
                    },
                  })
                }
              />
              Enable DNS MX Pre-Check ($0): skip paid email finder calls on
              domains without valid mail servers
            </label>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/40 p-3">
                <div className="text-xs font-semibold text-[#143D32]">
                  Finder Sequence (runs top-to-bottom until valid match)
                </div>
                {snap.waterfall.emailFinderOrder.map((id, idx) => {
                  const info = vendorNameById.get(id);
                  const active =
                    info?.status === "encrypted" ||
                    info?.status === "environment";
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-[#555E5B]">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold">
                          {info?.name || id}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            active
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {active ? "Active" : "No key (skips)"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Move ${id} up`}
                          className="gtm-btn px-1.5 py-0.5"
                          onClick={() =>
                            moveOrderItem("emailFinderOrder", idx, -1)
                          }
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${id} down`}
                          className="gtm-btn px-1.5 py-0.5"
                          onClick={() =>
                            moveOrderItem("emailFinderOrder", idx, 1)
                          }
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/40 p-3">
                <div className="text-xs font-semibold text-[#143D32]">
                  Optional SMTP Verifier Gate (discard bounced hits
                  automatically)
                </div>
                {snap.waterfall.emailVerifierOrder.map((id, idx) => {
                  const info = vendorNameById.get(id);
                  const active =
                    info?.status === "encrypted" ||
                    info?.status === "environment";
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-[#555E5B]">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold">
                          {info?.name || id}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            active
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {active ? "Active" : "No key (skips)"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Move ${id} up`}
                          className="gtm-btn px-1.5 py-0.5"
                          onClick={() =>
                            moveOrderItem("emailVerifierOrder", idx, -1)
                          }
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${id} down`}
                          className="gtm-btn px-1.5 py-0.5"
                          onClick={() =>
                            moveOrderItem("emailVerifierOrder", idx, 1)
                          }
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Layer 3: 78+ BYOK Vendor Catalog + Custom Endpoints */}
          <section className="sheet space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3>
                <Database className="mr-1.5 inline h-4 w-4 text-[#143D32]" />
                78+ Third-Party Data Vendor Vault (BYOK)
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 rounded-xl border border-[#DCD9CF] bg-white px-2.5 py-1 text-xs">
                  <Search className="h-3.5 w-3.5 text-[#555E5B]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search vendor..."
                    className="w-40 bg-transparent text-xs outline-none"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={onlyConfigured}
                    onChange={(e) => setOnlyConfigured(e.target.checked)}
                  />
                  Configured only
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={`gtm-btn text-xs ${catFilter === "all" ? "primary" : ""}`}
                onClick={() => setCatFilter("all")}
              >
                All ({snap.catalog.length})
              </button>
              {vendorCategories.map((cat) => {
                const count = snap.catalog.filter(
                  (v) => v.category === cat,
                ).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    className={`gtm-btn text-xs ${catFilter === cat ? "primary" : ""}`}
                    onClick={() => setCatFilter(cat)}
                  >
                    {VENDOR_CATEGORY_LABELS[cat]} ({count})
                  </button>
                );
              })}
              <button
                type="button"
                className={`gtm-btn text-xs ${catFilter === "custom" ? "primary" : ""}`}
                onClick={() => setCatFilter("custom")}
              >
                Custom HTTP ({snap.customVendors.length})
              </button>
            </div>

            {/* Custom Vendor Cards when viewing All or Custom */}
            {(catFilter === "all" || catFilter === "custom") &&
              snap.customVendors.length > 0 && (
                <div className="space-y-2">
                  <strong className="text-xs text-[#143D32]">
                    Registered Custom HTTP Vendors
                  </strong>
                  <div className="grid gap-3 md:grid-cols-2">
                    {snap.customVendors.map((cv) => (
                      <article
                        key={cv.id}
                        className="space-y-2 rounded-xl border border-[#143D32]/25 bg-[#F5F4F0]/50 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <strong className="text-sm text-[#143D32]">
                              {cv.name}
                            </strong>
                            <div className="font-mono text-[10px] text-[#555E5B]">
                              {cv.method} · path: {cv.primaryPath}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="gtm-btn text-red-700"
                            onClick={() =>
                              void postAction(
                                {
                                  action: "delete_custom_vendor",
                                  vendorId: cv.id,
                                },
                                `Deleted custom vendor "${cv.name}".`,
                              )
                            }
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="truncate font-mono text-[10px] text-[#555E5B]">
                          {cv.urlTemplate}
                        </div>
                        {cv.auth.placement !== "none" && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="password"
                              value={draftKeys[cv.id] || ""}
                              onChange={(e) =>
                                setDraftKeys((prev) => ({
                                  ...prev,
                                  [cv.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                cv.status === "encrypted"
                                  ? "Saved (paste to replace)..."
                                  : "Paste secret..."
                              }
                              className="flex-1 rounded-lg border border-[#DCD9CF] bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              className="gtm-btn primary"
                              onClick={() => void saveVendorSecret(cv.id)}
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              )}

            {/* Catalog Cards */}
            {catFilter !== "custom" && (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {filteredCatalog.map((v) => {
                  const configured =
                    v.status === "encrypted" || v.status === "environment";
                  return (
                    <article
                      key={v.id}
                      className="flex flex-col justify-between gap-2.5 rounded-xl border border-[#DCD9CF] bg-white p-3.5 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <strong className="text-sm text-[#181C1B]">
                              {v.name}
                            </strong>
                            <div className="text-[10px] text-[#555E5B]">
                              {VENDOR_CATEGORY_LABELS[v.category]}
                            </div>
                          </div>
                          {configured ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-900">
                              <CheckCircle2 className="h-3 w-3" />
                              {v.status}
                            </span>
                          ) : v.auth.placement === "none" ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                              Public API
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#F5F4F0] px-2 py-0.5 font-mono text-[10px] text-[#555E5B]">
                              Not set
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] leading-snug text-[#555E5B]">
                          {v.description}
                        </p>
                      </div>

                      <div className="space-y-2 border-t border-[#DCD9CF]/60 pt-2">
                        <div className="flex items-center justify-between font-mono text-[10px] text-[#555E5B]">
                          <span>
                            Est. ${v.estimatedUsdPerCall.toFixed(3)}/call
                          </span>
                          <a
                            href={v.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#143D32] underline"
                          >
                            Docs <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                        {v.auth.placement !== "none" && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="password"
                              aria-label={`${v.name} API key`}
                              value={draftKeys[v.id] || ""}
                              onChange={(e) =>
                                setDraftKeys((prev) => ({
                                  ...prev,
                                  [v.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                configured
                                  ? "Saved in Vault (replace)..."
                                  : `Paste ${v.name} key...`
                              }
                              className="min-w-0 flex-1 rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/40 px-2 py-1 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              className="gtm-btn primary px-2 py-1 text-[11px]"
                              onClick={() => void saveVendorSecret(v.id)}
                            >
                              <KeyRound className="h-3 w-3" /> Save
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              className="gtm-btn px-2 py-1 text-[11px]"
                              onClick={() => void testVendorSecret(v.id)}
                            >
                              Test
                            </button>
                            {configured && (
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Remove ${v.name} key`}
                                className="gtm-btn px-1.5 py-1 text-red-700"
                                onClick={() =>
                                  void removeVendorSecret(v.id, v.name)
                                }
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
