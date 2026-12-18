"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Cpu,
  ExternalLink,
  KeyRound,
  RotateCcw,
  Save,
  Wallet,
} from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import { SearchKeyField } from "@/components/SearchKeyField";
import type { AiModelConfig, GeminiModelOption } from "@/lib/types";

export function AiSettingsModule() {
  const { expireSession } = useAdminSession();
  const [aiConfig, setAiConfig] = useState<AiModelConfig | null>(null);
  const [creditsLeftUsd, setCreditsLeftUsd] = useState(0);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [keyStatus, setKeyStatus] = useState("");
  const [searchKeys, setSearchKeys] = useState({
    serpapi: "",
    firecrawl: "",
    exa: "",
  });
  const [emailKeys, setEmailKeys] = useState({
    hunter: "",
    apollo: "",
  });
  const [draftKey, setDraftKey] = useState("");
  const [availableModels, setAvailableModels] = useState<GeminiModelOption[]>(
    [],
  );
  const [draftModel, setDraftModel] = useState("gemini-3.1-pro-preview");
  const [draftCustomModel, setDraftCustomModel] = useState("");
  const [draftFallback, setDraftFallback] = useState("gemini-3.5-flash-lite");
  const [draftBudget, setDraftBudget] = useState("10");
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiSavedMsg, setAiSavedMsg] = useState("");
  const [aiTestError, setAiTestError] = useState("");
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await adminFetch("/api/admin/ai-config");
      const aiData = (await res.json()) as {
        config?: AiModelConfig;
        creditsLeftUsd?: number;
        apiKeyConfigured?: boolean;
        keyStatus?: string;
        searchKeys?: typeof searchKeys;
        emailKeys?: typeof emailKeys;
        availableModels?: GeminiModelOption[];
        error?: string;
      };
      if (!res.ok || !aiData.config) {
        throw Error(aiData.error || "Could not load AI configuration.");
      }
      setAiConfig(aiData.config);
      setCreditsLeftUsd(aiData.creditsLeftUsd ?? 0);
      setApiKeyConfigured(!!aiData.apiKeyConfigured);
      setKeyStatus(aiData.keyStatus || "");
      if (aiData.searchKeys) setSearchKeys(aiData.searchKeys);
      if (aiData.emailKeys) setEmailKeys(aiData.emailKeys);
      setAvailableModels(aiData.availableModels || []);
      setDraftModel(aiData.config.activeModel);
      setDraftFallback(aiData.config.fallbackModel);
      setDraftBudget(String(aiData.config.creditBudgetUsd));
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setLoadError(
          e instanceof Error ? e.message : "Could not load AI configuration.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveAiConfig(resetUsage = false) {
    setSavingAi(true);
    setAiSavedMsg("");
    setAiTestError("");
    try {
      const activeModel = draftCustomModel.trim() || draftModel;
      const budgetNum = Number(draftBudget);
      const res = await adminFetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeModel,
          fallbackModel: draftFallback,
          creditBudgetUsd:
            Number.isFinite(budgetNum) && budgetNum >= 0
              ? budgetNum
              : undefined,
          resetUsage,
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as {
          config: AiModelConfig;
          creditsLeftUsd: number;
        };
        setAiConfig(d.config);
        setCreditsLeftUsd(d.creditsLeftUsd);
        setDraftModel(d.config.activeModel);
        setDraftCustomModel("");
        setAiSavedMsg(
          resetUsage
            ? "Spend counter reset."
            : `Saved active model: ${d.config.activeModel}`,
        );
        setTimeout(() => setAiSavedMsg(""), 3000);
      } else {
        setAiTestError((await res.json()).error || "Could not save settings.");
      }
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setAiTestError("Could not reach the server.");
    } finally {
      setSavingAi(false);
    }
  }

  async function handleTestAiModel(
    action: "test" | "save" | "remove" = "test",
  ) {
    if (
      action === "remove" &&
      !window.confirm(
        "Remove the saved key and disable Gemini, including the environment fallback?",
      )
    )
      return;
    setTestingAi(true);
    setAiSavedMsg("");
    setAiTestError("");
    try {
      const activeModel = draftCustomModel.trim() || draftModel;
      const res = await adminFetch("/api/admin/ai-config", {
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
      if (typeof d.creditsLeftUsd === "number")
        setCreditsLeftUsd(d.creditsLeftUsd);
      if (d.ok) {
        setKeyStatus(d.keyStatus);
        setApiKeyConfigured(d.apiKeyConfigured);
        if (action !== "test") {
          setDraftKey("");
          await load();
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
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setAiTestError("Network error while testing model.");
    } finally {
      setTestingAi(false);
    }
  }

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Model &amp; providers</div>
          <h2>AI &amp; API settings</h2>
        </div>
        <button type="button" className="gtm-btn" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {loadError}
        </div>
      )}

      {!aiConfig ? (
        <p>Loading AI settings…</p>
      ) : (
        <>
          <section className="sheet space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD9CF] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#143D32]/10 text-[#143D32]">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <h3>Gemini API Key &amp; Model Configuration</h3>
                  <small>
                    Active:{" "}
                    <code className="font-semibold text-[#181C1B]">
                      {aiConfig.activeModel}
                    </code>{" "}
                    · Fallback: <code>{aiConfig.fallbackModel}</code>
                  </small>
                </div>
              </div>
              <div className="row">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    !apiKeyConfigured
                      ? "border-slate-200 bg-slate-100 text-slate-600"
                      : aiConfig.lastStatus === "ok" ||
                          aiConfig.lastStatus === "unconfigured"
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
                  className="gtm-btn"
                >
                  AI Studio Billing
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
              <label
                htmlFor="api-secret"
                className="flex items-center gap-2 text-sm font-semibold"
              >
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
                Testing uses the selected model and counts toward the budget.
                Removing disables the environment fallback.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <input
                  id="api-secret"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  style={{ marginTop: 0 }}
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder={
                    apiKeyConfigured
                      ? "Paste a replacement key"
                      : "Paste your Gemini API key"
                  }
                />
                <div className="row">
                  <button
                    type="button"
                    className="gtm-btn"
                    disabled={
                      savingAi ||
                      testingAi ||
                      (!apiKeyConfigured && !draftKey.trim())
                    }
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
                    {testingAi
                      ? "Working…"
                      : apiKeyConfigured
                        ? "Verify & replace"
                        : "Verify & save"}
                  </button>
                  <button
                    type="button"
                    className="gtm-btn text-red-700"
                    disabled={
                      savingAi ||
                      testingAi ||
                      ["missing", "disabled"].includes(keyStatus)
                    }
                    onClick={() => handleTestAiModel("remove")}
                  >
                    Remove key
                  </button>
                </div>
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

            <div className="fields">
              <label className="sm:col-span-2">
                Active Gemini Model (live from key + presets)
                <select
                  id="ai-model-select"
                  value={
                    availableModels.some((m) => m.id === draftModel)
                      ? draftModel
                      : ""
                  }
                  onChange={(e) => {
                    setDraftModel(e.target.value);
                    setDraftCustomModel("");
                  }}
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
              </label>
              <label>
                Fallback Model
                <select
                  id="ai-fallback-select"
                  value={draftFallback}
                  onChange={(e) => setDraftFallback(e.target.value)}
                >
                  <option value="gemini-3.5-flash-lite">
                    gemini-3.5-flash-lite
                  </option>
                  <option value="gemini-3.5-flash">gemini-3.5-flash</option>
                  {availableModels.slice(0, 8).map((m) => (
                    <option key={`fb-${m.id}`} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Local spending limit ($)
                <input
                  id="ai-budget-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={draftBudget}
                  onChange={(e) => setDraftBudget(e.target.value)}
                />
              </label>
            </div>

            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <input
                type="text"
                style={{ marginTop: 0 }}
                value={draftCustomModel}
                onChange={(e) => setDraftCustomModel(e.target.value)}
                placeholder="Or paste custom model ID (e.g. gemini-3.1-pro-preview)"
              />
              <div className="row">
                <button
                  type="button"
                  disabled={savingAi || testingAi}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Reset local AI usage and spending totals?",
                      )
                    )
                      void handleSaveAiConfig(true);
                  }}
                  className="gtm-btn"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Spend
                </button>
                <button
                  type="button"
                  disabled={
                    testingAi ||
                    savingAi ||
                    (!apiKeyConfigured && !draftKey.trim())
                  }
                  onClick={() => handleTestAiModel()}
                  className="gtm-btn"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {testingAi ? "Testing..." : "Test key & model"}
                </button>
                <button
                  type="button"
                  disabled={savingAi || testingAi}
                  onClick={() => handleSaveAiConfig(false)}
                  className="gtm-btn primary"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingAi ? "Saving..." : "Save AI Config"}
                </button>
              </div>
            </div>
          </section>

          <section className="sheet space-y-4">
            <h3>Budget &amp; Token Usage</h3>
            {creditsLeftUsd <= aiConfig.creditBudgetUsd * 0.15 && (
              <p className="text-xs font-semibold text-amber-800">
                Low AI budget. Requests exceeding the remaining estimate fall
                back to local analysis.
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4 md:col-span-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#181C1B]">
                    <Wallet className="h-4 w-4 text-[#143D32]" />
                    Estimated budget left
                  </span>
                  <span className="font-mono font-bold text-[#181C1B]">
                    ${creditsLeftUsd.toFixed(4)} / $
                    {aiConfig.creditBudgetUsd.toFixed(2)}
                  </span>
                </div>
                <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#DCD9CF]">
                  <div
                    className={`h-full rounded-full ${
                      aiConfig.creditBudgetUsd > 0 &&
                      creditsLeftUsd / aiConfig.creditBudgetUsd < 0.15
                        ? "bg-red-500"
                        : "bg-emerald-600"
                    }`}
                    style={{
                      width: `${
                        aiConfig.creditBudgetUsd > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (creditsLeftUsd / aiConfig.creditBudgetUsd) *
                                  100,
                              ),
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-[#555E5B]">
                  Spent ~${aiConfig.estimatedSpentUsd.toFixed(4)} across{" "}
                  {aiConfig.totalAiCalls} AI calls. Local estimate using token
                  counts and a search allowance. Actual provider charges can
                  differ.
                </p>
              </div>

              <div className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] p-4 text-xs">
                <div className="font-semibold text-[#181C1B]">Token Usage</div>
                <div className="mt-2 flex justify-between text-[#555E5B]">
                  <span>Input tokens</span>
                  <span className="font-mono font-semibold text-[#181C1B]">
                    {aiConfig.totalInputTokens.toLocaleString()}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-[#555E5B]">
                  <span>Output tokens</span>
                  <span className="font-mono font-semibold text-[#181C1B]">
                    {aiConfig.totalOutputTokens.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {aiConfig.lastError && aiConfig.lastStatus !== "ok" && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <strong>Last API Error:</strong> {aiConfig.lastError}
              </div>
            )}
          </section>

          <section className="sheet space-y-2">
            <h3>Search &amp; Crawling Providers</h3>
            <p>
              SerpApi searches Google for missing social profiles, up to six
              searches per company including competitors. Exa handles general
              web search. Firecrawl extracts up to four pages per company.
              Provider credits are separate from the Gemini budget.
            </p>
            {(["serpapi", "exa", "firecrawl"] as const).map((provider) => (
              <SearchKeyField
                key={provider}
                provider={provider}
                status={searchKeys[provider]}
                onStatus={(status) =>
                  setSearchKeys((prev) => ({ ...prev, [provider]: status }))
                }
              />
            ))}
          </section>

          <section className="sheet space-y-2">
            <h3>Work Email Waterfall Providers (Optional)</h3>
            <p>
              Marvoz AI research tables can optionally resolve verified work
              emails using Hunter.io, Apollo.io, and 75+ other BYOK vendors in
              your{" "}
              <Link
                href="/admin/vendors"
                className="font-semibold text-[#143D32] underline"
              >
                Data Vendors Hub
              </Link>
              . Leaving these blank skips email lookups at $0 cost.
            </p>
            {(["hunter", "apollo"] as const).map((provider) => (
              <SearchKeyField
                key={provider}
                provider={provider}
                status={emailKeys[provider]}
                onStatus={(status) =>
                  setEmailKeys((prev) => ({ ...prev, [provider]: status }))
                }
              />
            ))}
          </section>
        </>
      )}
    </div>
  );
}
