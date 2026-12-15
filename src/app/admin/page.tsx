"use client";

import { useEffect, useMemo, useState } from "react";
import { ProspectWorkspace } from "@/components/ProspectWorkspace";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Building2,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { SearchKeyField } from "@/components/SearchKeyField";
import { MarvozMark } from "@/components/MarvozLogo";
import { getGradeBadgeClass } from "@/components/ScoreRing";
import { BRAND } from "@/lib/brand";
import type { AiModelConfig, GeminiModelOption, InviteCode, LeadSubmission, ReportSummary } from "@/lib/types";

function getInviteStatus(inv: InviteCode): { label: string; className: string } {
  if (inv.revoked) return { label: "Revoked", className: "border-red-200 bg-red-50 text-red-700" };
  if (inv.expiresAt && new Date(inv.expiresAt).getTime() < Date.now()) {
    return { label: "Expired", className: "border-amber-200 bg-amber-50 text-amber-700" };
  }
  if (inv.maxUses !== null && inv.usesCount >= inv.maxUses) {
    return { label: "Exhausted", className: "border-slate-200 bg-slate-100 text-slate-600" };
  }
  return { label: "Active", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
}

export default function AdminDashboardPage() {
  const [checked, setChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [leads, setLeads] = useState<LeadSubmission[]>([]);
  const [salesVersion, refreshSales] = useState(0);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [selectedCodeFilter, setSelectedCodeFilter] = useState<string>("ALL");
  const [adminError, setAdminError] = useState("");
  const reportsByCode = useMemo(() => {
    const groups = new Map<string, ReportSummary[]>();
    for (const report of reports) {
      const code = (report.inviteCode || "LEGACY_UNKNOWN").toUpperCase();
      const group = groups.get(code);
      if (group) group.push(report);
      else groups.set(code, [report]);
    }
    return groups;
  }, [reports]);
  const visibleReports =
    selectedCodeFilter === "ALL" ? reports : reportsByCode.get(selectedCodeFilter.toUpperCase()) || [];
  const inviteLookup = useMemo(() => new Map(invites.map((i) => [i.code, i])), [invites]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState<boolean>(false);
  const [aiConfig, setAiConfig] = useState<AiModelConfig | null>(null);
  const [creditsLeftUsd, setCreditsLeftUsd] = useState<number>(0);
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean>(false);
  const [keyStatus, setKeyStatus] = useState("");
  const [searchKeys, setSearchKeys] = useState({ serpapi: "", firecrawl: "", exa: "" });
  const [draftKey, setDraftKey] = useState("");
  const [availableModels, setAvailableModels] = useState<GeminiModelOption[]>([]);
  const [draftModel, setDraftModel] = useState<string>("gemini-3.1-pro-preview");
  const [draftCustomModel, setDraftCustomModel] = useState<string>("");
  const [draftFallback, setDraftFallback] = useState<string>("gemini-3.5-flash-lite");
  const [draftBudget, setDraftBudget] = useState<string>("10");
  const [savingAi, setSavingAi] = useState<boolean>(false);
  const [testingAi, setTestingAi] = useState<boolean>(false);
  const [aiSavedMsg, setAiSavedMsg] = useState<string>("");
  const [aiTestError, setAiTestError] = useState<string>("");
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState<string>("5");
  const [expiresInDays, setExpiresInDays] = useState<string>("30");
  const [creating, setCreating] = useState(false);
  const [latestCreated, setLatestCreated] = useState<InviteCode | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function loadAdminData() {
    setAdminError("");
    try {
      const [invRes, aiRes] = await Promise.all([fetch("/api/admin/invites"), fetch("/api/admin/ai-config")]);
      if (invRes.status === 401 || aiRes.status === 401) {
        setAuthenticated(false);
        setDraftKey("");
        setAuthError("Your session expired. Sign in again.");
        return;
      }
      if (!invRes.ok || !aiRes.ok) setAdminError("Some dashboard data could not be loaded. Retry to refresh.");
      if (invRes.ok) {
        const data = (await invRes.json()) as {
          invites: InviteCode[];
          leads: LeadSubmission[];
          reports: ReportSummary[];
        };
        setInvites(data.invites || []);
        setLeads(data.leads || []);
        setReports(data.reports || []);
      }
      if (aiRes.ok) {
        const aiData = (await aiRes.json()) as {
          config: AiModelConfig;
          creditsLeftUsd: number;
          apiKeyConfigured: boolean;
          keyStatus: string;
          searchKeys: typeof searchKeys;
          availableModels: GeminiModelOption[];
        };
        setAiConfig(aiData.config);
        setCreditsLeftUsd(aiData.creditsLeftUsd);
        setApiKeyConfigured(aiData.apiKeyConfigured);
        setKeyStatus(aiData.keyStatus);
        setSearchKeys(aiData.searchKeys);
        setAvailableModels(aiData.availableModels || []);
        setDraftModel(aiData.config.activeModel);
        setDraftFallback(aiData.config.fallbackModel);
        setDraftBudget(String(aiData.config.creditBudgetUsd));
      }
    } catch {
      setAdminError("Dashboard unavailable. Check the connection and retry.");
    }
  }

  async function handleSaveAiConfig(resetUsage = false) {
    setSavingAi(true);
    setAiSavedMsg("");
    setAiTestError("");
    try {
      const activeModel = draftCustomModel.trim() || draftModel;
      const budgetNum = Number(draftBudget);
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeModel,
          fallbackModel: draftFallback,
          creditBudgetUsd: Number.isFinite(budgetNum) && budgetNum >= 0 ? budgetNum : undefined,
          resetUsage,
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as { config: AiModelConfig; creditsLeftUsd: number };
        setAiConfig(d.config);
        setCreditsLeftUsd(d.creditsLeftUsd);
        setDraftModel(d.config.activeModel);
        setDraftCustomModel("");
        setAiSavedMsg(resetUsage ? "Spend counter reset." : `Saved active model: ${d.config.activeModel}`);
        setTimeout(() => setAiSavedMsg(""), 3000);
      } else setAiTestError((await res.json()).error || "Could not save settings.");
    } catch {
      setAiTestError("Could not reach the server.");
    } finally {
      setSavingAi(false);
    }
  }

  async function handleTestAiModel(action: "test" | "save" | "remove" = "test") {
    if (
      action === "remove" &&
      !window.confirm("Remove the saved key and disable Gemini, including the environment fallback?")
    )
      return;
    setTestingAi(true);
    setAiSavedMsg("");
    setAiTestError("");
    try {
      const activeModel = draftCustomModel.trim() || draftModel;
      const res = await fetch("/api/admin/ai-config", {
        method: action === "remove" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body:
          action === "remove"
            ? undefined
            : JSON.stringify({
                testConnection: true,
                activeModel,
                apiKey: draftKey.trim() || undefined,
                saveKey: action === "save",
              }),
      });
      const d = (await res.json()) as {
        ok?: boolean;
        apiKeyConfigured: boolean;
        keyStatus: string;
        model?: string;
        error?: string;
        config?: AiModelConfig;
        creditsLeftUsd?: number;
      };
      if (d.config) setAiConfig(d.config);
      if (typeof d.creditsLeftUsd === "number") setCreditsLeftUsd(d.creditsLeftUsd);
      if (d.ok) {
        setKeyStatus(d.keyStatus);
        setApiKeyConfigured(d.apiKeyConfigured);
        if (action !== "test") {
          setDraftKey("");
          await loadAdminData();
        }
        setAiSavedMsg(
          action === "remove"
            ? "Key removed. Gemini is disabled."
            : action === "save"
              ? "Key verified and saved."
              : draftKey.trim()
                ? "Key accepted. Save to use it for scans."
                : "Saved connection verified.",
        );
      } else {
        setAiTestError(d.error || "Model test failed.");
      }
    } catch {
      setAiTestError("Network error while testing model.");
    } finally {
      setTestingAi(false);
    }
  }

  useEffect(() => {
    fetch("/api/admin/auth")
      .then((r) => r.json())
      .then((d: { authenticated: boolean }) => {
        setAuthenticated(d.authenticated);

        if (d.authenticated) loadAdminData();
      })
      .catch(() => setAuthError("Could not check your session. Please sign in again."))
      .finally(() => setChecked(true));
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: adminCode }),
      });
      const data = (await res.json()) as { authenticated?: boolean; error?: string };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid admin code.");
        return;
      }
      setAuthenticated(true);
      setAdminCode("");
      await loadAdminData();
    } catch {
      setAuthError("Could not reach admin authentication endpoint.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    try {
      if (!(await fetch("/api/admin/auth", { method: "DELETE" })).ok) throw Error();
    } catch {
      setAdminError("Sign out failed. Please retry before leaving this device.");
      return;
    }
    setDraftKey("");
    setAuthenticated(false);
    setInvites([]);
    setLeads([]);
    setReports([]);
    setSelectedCodeFilter("ALL");
    setLatestCreated(null);
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim() || "Private Client",
          maxUses: maxUses === "unlimited" ? null : Number(maxUses),
          expiresInDays: expiresInDays === "never" ? null : Number(expiresInDays),
        }),
      });
      if (res.ok) {
        const { invite } = (await res.json()) as { invite: InviteCode };
        setLatestCreated(invite);
        setLabel("");
        await loadAdminData();
      } else setAdminError("Could not create the invite. Check the label and try again.");
    } catch {
      setAdminError("Could not create the invite. Check your connection.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleRevoke(inv: InviteCode) {
    try {
      const res = await fetch("/api/admin/invites", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: inv.id, revoked: !inv.revoked }),
      });
      if (!res.ok) throw Error();
      await loadAdminData();
    } catch {
      setAdminError("Could not update access. Reload and try again.");
    }
  }

  async function copyCode(id: string, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  }

  async function handleDeleteReport(id: string, companyName: string) {
    if (
      !window.confirm(
        `Delete the stored report and its research for "${companyName}"? Deleting the last report for this domain also removes account notes. Enquiries stay on file. This cannot be undone.`,
      )
    ) {
      return;
    }
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/reports?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        refreshSales((v) => v + 1);
        setReports((prev) => prev.filter((r) => r.id !== id));
      } else throw Error();
    } catch {
      setAdminError("Could not delete this report. Reload and retry.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleClearAllReports() {
    if (reports.length === 0) return;
    if (
      !window.confirm(
        `Delete ALL ${reports.length} stored report(s)? This permanently clears all search history, research and account notes. Enquiries stay on file. This cannot be undone.`,
      )
    ) {
      return;
    }
    setClearingAll(true);
    try {
      const res = await fetch("/api/admin/reports?all=true", { method: "DELETE" });
      if (res.ok) {
        refreshSales((v) => v + 1);
        setReports([]);
        setSelectedCodeFilter("ALL");
      } else throw Error();
    } catch {
      setAdminError("Could not clear the reports. Reload and retry.");
    } finally {
      setClearingAll(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F4F0] pb-16 text-[#181C1B]">
      <header className="no-print apple-chrome sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
              <MarvozMark className="h-7 w-7" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#181C1B]">{BRAND.COMPANY_NAME} — Admin Dashboard</div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E9B87]">
                Invite Codes · Reports · AI Model
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Client Portal
            </Link>
            {authenticated && (
              <button
                type="button"
                onClick={handleLogout}
                className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#555E5B] hover:border-[#6E9B87] hover:text-[#181C1B]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pt-10">
        {!checked ? (
          <div className="apple-card mx-auto max-w-md rounded-[20px] p-8 text-center text-sm text-[#555E5B]">
            Checking admin session...
          </div>
        ) : !authenticated ? (
          <div className="apple-card mx-auto mt-10 max-w-md rounded-[22px] p-8">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]">
                <MarvozMark className="h-7 w-7" />
              </div>
              <div>
                <h1 className="text-base font-bold text-[#181C1B]">Admin Access Only</h1>
                <p className="text-xs text-[#555E5B]">Enter your assigned admin code.</p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-code"
                  className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]"
                >
                  Admin code
                </label>
                <input
                  id="admin-code"
                  type="password"
                  value={adminCode}
                  onChange={(e) => setAdminCode(e.target.value)}
                  placeholder="private code"
                  required
                  className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm tracking-wider text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                />
              </div>

              {authError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="apple-press w-full rounded-full bg-[#143D32] px-4 py-3 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
              >
                {authLoading ? "Verifying..." : "Enter Admin Dashboard"}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-8">
            <ProspectWorkspace key={salesVersion} />
            <div className="space-y-8 no-print">
              {adminError && (
                <div
                  className="sticky top-20 z-20 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {adminError}{" "}
                  <button className="underline" onClick={() => void loadAdminData()}>
                    Reload dashboard
                  </button>
                </div>
              )}
              {/* Privacy Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#6E9B87]/35 bg-[#143D32]/5 px-5 py-3.5 text-xs text-[#143D32]">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#143D32]" />
                  <span>
                    <strong>Strict Client Isolation Active:</strong> Users authenticated with invite codes can only
                    see audits in their assigned workspace. Issue a separate code for each client.
                  </span>
                </div>
                <div className="flex items-center gap-4 font-mono text-[11px] font-semibold">
                  <span>{invites.filter((i) => getInviteStatus(i).label === "Active").length} active codes</span>
                  <span>{reports.length} total audits</span>
                  <span>{leads.length} meeting requests</span>
                </div>
              </div>

              {/* Configurable AI Model & Credits Left */}
              {aiConfig && (
                <section id="admin-ai" className="apple-card rounded-[22px] p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD9CF] pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#143D32]/10 text-[#143D32]">
                        <Cpu className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-bold text-[#181C1B]">AI Model &amp; Credits Tracker</h2>
                        <p className="text-xs text-[#555E5B]">
                          Active: <code className="font-semibold text-[#181C1B]">{aiConfig.activeModel}</code> ·
                          Fallback: <code className="text-slate-700">{aiConfig.fallbackModel}</code>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          !apiKeyConfigured
                            ? "border-slate-200 bg-slate-100 text-slate-600"
                            : aiConfig.lastStatus === "ok" || aiConfig.lastStatus === "unconfigured"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : aiConfig.lastStatus === "depleted"
                                ? "border-red-200 bg-red-50 text-red-700"
                                : "border-amber-200 bg-amber-50 text-amber-700"
                        }`}
                      >
                        {!apiKeyConfigured
                          ? "No API Key"
                          : aiConfig.lastStatus === "ok"
                            ? "Healthy"
                            : aiConfig.lastStatus === "unconfigured"
                              ? "Ready"
                              : aiConfig.lastStatus === "depleted"
                                ? "Credits Depleted (402)"
                                : "API Error"}
                      </span>
                      <a
                        href="https://ai.studio/projects"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        AI Studio Billing
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  <div className="mt-5 rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
                    <label htmlFor="api-secret" className="flex items-center gap-2 text-sm font-semibold">
                      <KeyRound size={16} />
                      Gemini API key
                    </label>
                    <p className="mt-1 text-xs text-[#555E5B]">
                      {keyStatus === "encrypted"
                        ? "Encrypted key saved."
                        : keyStatus === "environment"
                          ? "Using the server environment key."
                          : keyStatus === "unreadable"
                            ? "Cannot decrypt saved key. Check MARVOZ_SECRET."
                            : keyStatus === "invalid"
                              ? "Environment key is invalid or retired. Replace it below."
                              : "Gemini is disabled."}{" "}
                      Testing uses the selected model and counts toward the budget. Removing disables the
                      environment fallback.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        id="api-secret"
                        type="password"
                        autoComplete="new-password"
                        spellCheck={false}
                        value={draftKey}
                        onChange={(e) => setDraftKey(e.target.value)}
                        placeholder={apiKeyConfigured ? "Paste a replacement key" : "Paste your Gemini API key"}
                        className="min-w-0 grow rounded-xl border border-[#DCD9CF] bg-white px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        className="gtm-btn"
                        disabled={savingAi || testingAi || (!apiKeyConfigured && !draftKey.trim())}
                        onClick={() => handleTestAiModel()}
                      >
                        Test key
                      </button>
                      <button
                        type="button"
                        className="gtm-btn primary"
                        disabled={savingAi || testingAi || !draftKey.trim()}
                        onClick={() => handleTestAiModel("save")}
                      >
                        {testingAi ? "Working…" : apiKeyConfigured ? "Verify & replace" : "Verify & save"}
                      </button>
                      <button
                        type="button"
                        className="gtm-btn text-red-700"
                        disabled={savingAi || testingAi || ["missing", "disabled"].includes(keyStatus)}
                        onClick={() => handleTestAiModel("remove")}
                      >
                        Remove key
                      </button>
                    </div>
                    {aiTestError && (
                      <p role="alert" className="mt-2 text-xs text-red-700">
                        {aiTestError}
                      </p>
                    )}
                    {aiSavedMsg && (
                      <p role="status" className="mt-2 text-xs text-emerald-700">
                        {aiSavedMsg}
                      </p>
                    )}
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Social discovery, web search and crawling</h3>
                  <p className="mt-1 text-xs text-[#555E5B]">
                    SerpApi searches Google for missing social profiles, up to six searches per company including
                    competitors. Exa handles general web search. Firecrawl extracts up to four pages per company.
                    Provider credits are separate from the Gemini budget.
                  </p>
                  {(["serpapi", "exa", "firecrawl"] as const).map((provider) => (
                    <SearchKeyField
                      key={provider}
                      provider={provider}
                      status={searchKeys[provider]}
                      onStatus={(status) => setSearchKeys((prev) => ({ ...prev, [provider]: status }))}
                    />
                  ))}
                  {creditsLeftUsd <= aiConfig.creditBudgetUsd * 0.15 && (
                    <p className="mt-3 text-xs font-semibold text-amber-800">
                      Low AI budget. Requests exceeding the remaining estimate fall back to local analysis.
                    </p>
                  )}
                  {/* Credits Left Summary */}
                  <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 md:col-span-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <Wallet className="h-4 w-4 text-blue-600" />
                          Estimated budget left
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          ${creditsLeftUsd.toFixed(4)} / ${aiConfig.creditBudgetUsd.toFixed(2)}
                        </span>
                      </div>
                      <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${
                            aiConfig.creditBudgetUsd > 0 && creditsLeftUsd / aiConfig.creditBudgetUsd < 0.15
                              ? "bg-red-500"
                              : "bg-emerald-500"
                          }`}
                          style={{
                            width: `${
                              aiConfig.creditBudgetUsd > 0
                                ? Math.min(100, Math.round((creditsLeftUsd / aiConfig.creditBudgetUsd) * 100))
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">
                        Spent ~${aiConfig.estimatedSpentUsd.toFixed(4)} across {aiConfig.totalAiCalls} AI calls.
                        Local estimate using token counts and a search allowance. Actual provider charges can
                        differ.
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                      <div className="font-semibold text-slate-700">Token Usage</div>
                      <div className="mt-2 flex justify-between text-slate-600">
                        <span>Input tokens</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {aiConfig.totalInputTokens.toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-1 flex justify-between text-slate-600">
                        <span>Output tokens</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {aiConfig.totalOutputTokens.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {aiConfig.lastError && aiConfig.lastStatus !== "ok" && (
                    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      <strong>Last API Error:</strong> {aiConfig.lastError}
                    </div>
                  )}

                  {/* Model & Budget Controls */}
                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="ai-model-select"
                        className="mb-1 block text-[11px] font-semibold text-slate-600"
                      >
                        Active Gemini Model (live from key + presets)
                      </label>
                      <select
                        id="ai-model-select"
                        value={availableModels.some((m) => m.id === draftModel) ? draftModel : ""}
                        onChange={(e) => {
                          setDraftModel(e.target.value);
                          setDraftCustomModel("");
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                      >
                        {!availableModels.some((m) => m.id === draftModel) && (
                          <option value="">{draftModel} (Custom)</option>
                        )}
                        {availableModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id} — {m.displayName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="ai-fallback-select"
                        className="mb-1 block text-[11px] font-semibold text-slate-600"
                      >
                        Fallback Model
                      </label>
                      <select
                        id="ai-fallback-select"
                        value={draftFallback}
                        onChange={(e) => setDraftFallback(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                        <option value="gemini-3.5-flash">gemini-3.5-flash</option>
                        {availableModels.slice(0, 8).map((m) => (
                          <option key={`fb-${m.id}`} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="ai-budget-input"
                        className="mb-1 block text-[11px] font-semibold text-slate-600"
                      >
                        Local spending limit ($)
                      </label>
                      <input
                        id="ai-budget-input"
                        type="number"
                        min="0"
                        step="0.01"
                        value={draftBudget}
                        onChange={(e) => setDraftBudget(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <input
                      type="text"
                      value={draftCustomModel}
                      onChange={(e) => setDraftCustomModel(e.target.value)}
                      placeholder="Or paste custom model ID (e.g. gemini-3.1-pro-preview)"
                      className="min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingAi || testingAi}
                        onClick={() => {
                          if (window.confirm("Reset local AI usage and spending totals?"))
                            void handleSaveAiConfig(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset Spend
                      </button>
                      <button
                        type="button"
                        disabled={testingAi || savingAi || (!apiKeyConfigured && !draftKey.trim())}
                        onClick={() => handleTestAiModel()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                      >
                        <Cpu className="h-3.5 w-3.5" />
                        {testingAi ? "Testing..." : "Test key & model"}
                      </button>
                      <button
                        type="button"
                        disabled={savingAi || testingAi}
                        onClick={() => handleSaveAiConfig(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingAi ? "Saving..." : "Save AI Config"}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Generate Invite Code Form */}
              <section id="admin-invites" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="mb-4 flex items-center gap-2">
                  <Plus className="h-5 w-5 text-blue-600" />
                  <h2 className="text-base font-bold text-slate-900">Generate New Invite Code</h2>
                </div>

                <form onSubmit={handleCreateInvite} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Client / Company label (optional)"
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none sm:col-span-1"
                  />
                  <select
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="1">1 sign-in</option>
                    <option value="5">5 sign-ins</option>
                    <option value="25">25 sign-ins</option>
                    <option value="unlimited">Unlimited uses</option>
                  </select>
                  <select
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="7">Expires in 7 days</option>
                    <option value="30">Expires in 30 days</option>
                    <option value="90">Expires in 90 days</option>
                    <option value="never">Never expires</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {creating ? "Generating..." : "Generate Invite Code"}
                  </button>
                </form>

                {latestCreated && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <div className="text-xs text-emerald-900">
                      New code generated for <strong>{latestCreated.label}</strong>:{" "}
                      <code className="ml-1 rounded bg-white px-2.5 py-1 font-mono text-sm font-bold text-slate-900 ring-1 ring-emerald-200">
                        {latestCreated.code}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyCode(latestCreated.id, latestCreated.code)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      {copiedId === latestCreated.id ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === latestCreated.id ? "Copied" : "Copy Code"}
                    </button>
                  </div>
                )}
              </section>

              {/* Invite Codes Table */}
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-slate-600" />
                    <h2 className="text-sm font-bold text-slate-900">Generated Invite Codes</h2>
                  </div>
                  <span className="text-xs text-slate-500">{invites.length} total</span>
                </div>
                {invites.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No invite codes generated yet. Create one above to share access with a private client.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-6 py-3">Code</th>
                          <th className="px-6 py-3">Label</th>
                          <th className="px-6 py-3">Usage</th>
                          <th className="px-6 py-3">Searches</th>
                          <th className="px-6 py-3">Expires</th>
                          <th className="px-6 py-3">Status</th>
                          <th className="px-6 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {invites.map((inv) => {
                          const status = getInviteStatus(inv);
                          return (
                            <tr key={inv.id} className="hover:bg-slate-50/70">
                              <td className="px-6 py-3.5 font-mono font-bold text-slate-900">{inv.code}</td>
                              <td className="px-6 py-3.5 text-slate-700">{inv.label}</td>
                              <td className="px-6 py-3.5 text-slate-600">
                                {inv.usesCount} / {inv.maxUses ?? "∞"}
                              </td>
                              <td className="px-6 py-3.5">
                                {(() => {
                                  const count = reportsByCode.get(inv.code.toUpperCase())?.length || 0;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedCodeFilter(inv.code);
                                        document
                                          .getElementById("admin-search-history")
                                          ?.scrollIntoView({ behavior: "smooth" });
                                      }}
                                      className="font-semibold text-blue-600 hover:underline"
                                    >
                                      {count} {count === 1 ? "audit" : "audits"}
                                    </button>
                                  );
                                })()}
                              </td>
                              <td className="px-6 py-3.5 text-slate-500">
                                {inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString() : "Never"}
                              </td>
                              <td className="px-6 py-3.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${status.className}`}
                                >
                                  {status.label}
                                </span>
                              </td>
                              <td className="px-6 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => copyCode(inv.id, inv.code)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    {copiedId === inv.id ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                    {copiedId === inv.id ? "Copied" : "Copy"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleRevoke(inv)}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                                      inv.revoked
                                        ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                                        : "border-red-200 text-red-700 hover:bg-red-50"
                                    }`}
                                  >
                                    {inv.revoked ? <RotateCcw className="h-3 w-3" /> : <Ban className="h-3 w-3" />}
                                    {inv.revoked ? "Restore" : "Revoke"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Search History Filtered by Invite Code (Admin Only) */}
              <section
                id="admin-search-history"
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="border-b border-slate-100 px-6 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Search className="h-4 w-4 text-slate-600" />
                      <h2 className="text-sm font-bold text-slate-900">
                        Search History by Invite Code (Unredacted Access)
                      </h2>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500">
                        Showing {visibleReports.length} of {reports.length} audits
                      </span>
                      <button
                        type="button"
                        disabled={reports.length === 0 || clearingAll}
                        onClick={handleClearAllReports}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {clearingAll ? "Clearing..." : "Clear All Reports"}
                      </button>
                    </div>
                  </div>

                  {/* Invite Code Filter Pills */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCodeFilter("ALL")}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        selectedCodeFilter === "ALL"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      All Codes ({reports.length})
                    </button>
                    {Array.from(new Set([...invites.map((i) => i.code), ...reportsByCode.keys()])).map((code) => {
                      const invMatch = inviteLookup.get(code);
                      const count = reportsByCode.get(code.toUpperCase())?.length || 0;
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setSelectedCodeFilter(code)}
                          className={`rounded-full border px-3 py-1 font-mono text-[11px] font-semibold transition ${
                            selectedCodeFilter.toUpperCase() === code.toUpperCase()
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:border-blue-300"
                          }`}
                        >
                          {code}
                          {invMatch ? ` (${invMatch.label})` : ""} · {count}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {visibleReports.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No reports match the selected workspace.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-6 py-3">Company</th>
                          <th className="px-6 py-3">Industry</th>
                          <th className="px-6 py-3">Invite Code</th>
                          <th className="px-6 py-3">Score</th>
                          <th className="px-6 py-3">Date</th>
                          <th className="px-6 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleReports.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3.5">
                              <div className="font-semibold text-slate-900">{r.companyName}</div>
                              <div className="text-[11px] text-slate-500">{r.domain}</div>
                            </td>
                            <td className="px-6 py-3.5 text-slate-600">{r.industry || "B2B"}</td>
                            <td className="px-6 py-3.5 font-mono text-[11px] font-semibold text-slate-700">
                              {r.inviteCode || "LEGACY_UNKNOWN"}
                            </td>
                            <td className="px-6 py-3.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getGradeBadgeClass(r.grade)}`}
                              >
                                {r.overallScore}/100 ({r.grade})
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-slate-500">
                              {new Date(r.createdAt).toLocaleString()}
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Link
                                  href={`/report/${r.id}`}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                                >
                                  Open Unredacted
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                                <button
                                  type="button"
                                  disabled={deletingId === r.id}
                                  onClick={() => handleDeleteReport(r.id, r.companyName)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                  aria-label={`Delete report for ${r.companyName}`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {deletingId === r.id ? "..." : "Clear"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Captured Meeting Leads */}
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-slate-600" />
                    <h2 className="text-sm font-bold text-slate-900">
                      <span id="admin-leads">Leads &amp; enquiries</span>
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">{leads.length} captured</span>
                </div>
                {leads.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">No meeting requests submitted yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-6 py-3">Prospect</th>
                          <th className="px-6 py-3">Work Email</th>
                          <th className="px-6 py-3">Audited Company</th>
                          <th className="px-6 py-3">Submitted</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leads.map((l) => (
                          <tr key={l.id} className="hover:bg-slate-50/70">
                            <td className="px-6 py-3.5 font-semibold text-slate-900">{l.name}</td>
                            <td className="px-6 py-3.5 text-[#143D32]">
                              {l.email}
                              <small className="block">
                                {l.requestType} · {l.visitorCompany}
                              </small>
                            </td>
                            <td className="px-6 py-3.5 text-slate-700">
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                                <a className="underline" href={"/admin?report=" + l.reportId}>
                                  {l.companyName} ({l.domain})
                                </a>
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-slate-500">
                              {new Date(l.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
