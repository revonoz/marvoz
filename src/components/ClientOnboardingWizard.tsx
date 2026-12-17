"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { MarvozMark } from "@/components/MarvozLogo";
import { BRAND } from "@/lib/brand";
import {
  brandVoiceOptions,
  crmOptions,
  engagementModels,
  extractExclusionsFromText,
  onboardingSteps,
  outboundChannelOptions,
  paidChannelOptions,
  parseDormantLeadsCsv,
  pixelOptions,
  slaOptions,
  type AdsScope,
  type CalibrationVerdict,
  type IntakeAnswers,
} from "@/lib/sales/onboarding";

interface Props {
  token: string;
  initial: {
    clientName: string;
    status: "draft" | "in_progress" | "submitted";
    currentStep: number;
    submittedAt: string | null;
    answers: IntakeAnswers;
  };
}

const inputCls =
  "mt-1.5 block w-full rounded-xl border border-[#DCD9CF] bg-white px-3.5 py-2.5 text-sm text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:outline-none focus:ring-2 focus:ring-[#143D32]/15";
const labelCls = "block text-xs font-semibold text-[#181C1B]";

function toggleTag(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function ClientOnboardingWizard({ token, initial }: Props) {
  const [step, setStep] = useState(
    Math.max(0, Math.min(onboardingSteps.length - 1, initial.currentStep || 0)),
  );
  const [answers, setAnswers] = useState<IntakeAnswers>(initial.answers);
  const [replaceEdited, setReplaceEdited] = useState(false);
  const [prefilling, setPrefilling] = useState(false);
  const [prefillMsg, setPrefillMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveState, setSaveState] = useState<string>(
    initial.status === "submitted" ? "Submitted" : "Draft ready",
  );
  const [error, setError] = useState("");
  const [submittedResult, setSubmittedResult] = useState<{
    submittedAt: string;
    syncMode: "auto_applied" | "pending_review" | null;
  } | null>(
    initial.status === "submitted" && initial.submittedAt
      ? { submittedAt: initial.submittedAt, syncMode: null }
      : null,
  );
  const [editingAfterSubmit, setEditingAfterSubmit] = useState(false);
  const [exclusionImportText, setExclusionImportText] = useState("");
  const [exclusionImportNote, setExclusionImportNote] = useState("");
  const [dormantImportText, setDormantImportText] = useState("");
  const [dormantImportNote, setDormantImportNote] = useState("");

  const patchSection = <
    K extends keyof Omit<IntakeAnswers, "prefillMeta" | "calibration">,
  >(
    section: K,
    patch: Partial<IntakeAnswers[K]>,
  ) => {
    setAnswers((prev) => ({
      ...prev,
      [section]: { ...prev[section], ...patch },
    }));
    setSaveState("Unsaved edits");
    setError("");
  };

  function updateCalibration(
    id: string,
    patch: { verdict?: CalibrationVerdict; reason?: string },
  ) {
    setAnswers((prev) => ({
      ...prev,
      calibration: prev.calibration.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
    setSaveState("Unsaved edits");
    setError("");
  }

  function handleExclusionImport(rawText: string) {
    const res = extractExclusionsFromText(rawText, answers.outbound.exclusions);
    patchSection("outbound", { exclusions: res.mergedText });
    setExclusionImportText("");
    setExclusionImportNote(
      `Processed ${res.totalRows} row(s): added ${res.addedDomains.length} domain(s), ${res.addedNames.length} company name(s)${res.skippedWebmail ? `, skipped ${res.skippedWebmail} personal webmail entry(s)` : ""}.`,
    );
  }

  function handleDormantImport(rawText: string) {
    const res = parseDormantLeadsCsv(rawText, answers.outbound.dormantLeads);
    patchSection("outbound", { dormantLeads: res.leads });
    setDormantImportText("");
    setDormantImportNote(
      `Added ${res.addedCount} lead(s)${res.skippedDuplicates ? `, skipped ${res.skippedDuplicates} duplicate(s)` : ""}${res.skippedWebmailEmails ? `, noted ${res.skippedWebmailEmails} personal email(s)` : ""}.`,
    );
  }

  async function onCsvFileChange(
    e: React.ChangeEvent<HTMLInputElement>,
    handler: (raw: string) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handler(text);
    e.target.value = "";
  }

  async function persistDraft(
    nextStep = step,
    currentAnswers = answers,
  ): Promise<boolean> {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/onboard/${encodeURIComponent(token)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentStep: nextStep,
          answers: currentAnswers,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not save draft.");
        return false;
      }
      setSaveState(
        "Draft saved · " +
          new Date(data.updatedAt || Date.now()).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
      );
      return true;
    } catch {
      setError(
        "Network error while saving draft. Your inputs remain in this tab.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handlePrefill() {
    const raw = answers.company.website.trim();
    if (!raw) {
      setError(
        "Enter your website domain or URL first (e.g. https://company.com).",
      );
      return;
    }
    setPrefilling(true);
    setError("");
    setPrefillMsg("");
    try {
      const res = await fetch(
        `/api/onboard/${encodeURIComponent(token)}/prefill`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ website: raw }),
        },
      );
      const data = (await res.json()) as {
        prefill?: Partial<IntakeAnswers>;
        error?: string;
      };
      if (!res.ok || !data.prefill) {
        setError(data.error || "Could not scan that website.");
        return;
      }
      const p = data.prefill;
      const pick = (current: string, detected?: string) =>
        replaceEdited
          ? detected || current
          : current.trim()
            ? current
            : detected || "";

      const nextAnswers: IntakeAnswers = {
        ...answers,
        company: {
          ...answers.company,
          companyName: pick(
            answers.company.companyName,
            p.company?.companyName,
          ),
          website: p.company?.website || answers.company.website,
          industry: pick(answers.company.industry, p.company?.industry),
          primaryOffer: pick(
            answers.company.primaryOffer,
            p.company?.primaryOffer,
          ),
          problemSolved: pick(
            answers.company.problemSolved,
            p.company?.problemSolved,
          ),
          engagementModel: pick(
            answers.company.engagementModel,
            p.company?.engagementModel,
          ),
        },
        icp: {
          ...answers.icp,
          targetIndustries: pick(
            answers.icp.targetIndustries,
            p.icp?.targetIndustries,
          ),
          companySizeBands: pick(
            answers.icp.companySizeBands,
            p.icp?.companySizeBands,
          ),
          decisionMakers: pick(
            answers.icp.decisionMakers,
            p.icp?.decisionMakers,
          ),
        },
        signals: {
          ...answers.signals,
          buyingTriggers: pick(
            answers.signals.buyingTriggers,
            p.signals?.buyingTriggers,
          ),
        },
        proof: {
          ...answers.proof,
          certifications: pick(
            answers.proof.certifications,
            p.proof?.certifications,
          ),
          execLinkedInUrls: pick(
            answers.proof.execLinkedInUrls,
            p.proof?.execLinkedInUrls,
          ),
        },
        ads: {
          ...answers.ads,
          installedPixels: Array.from(
            new Set([
              ...(replaceEdited ? [] : answers.ads.installedPixels),
              ...(p.ads?.installedPixels || []),
            ]),
          ),
          landingPagesAndMagnets: pick(
            answers.ads.landingPagesAndMagnets,
            p.ads?.landingPagesAndMagnets,
          ),
        },
        handoff: {
          ...answers.handoff,
          crmUsed: pick(answers.handoff.crmUsed, p.handoff?.crmUsed),
        },
        prefillMeta: p.prefillMeta ?? answers.prefillMeta,
      };
      setAnswers(nextAnswers);
      setPrefillMsg(
        p.prefillMeta?.detectedTech.length
          ? `Detected ${p.prefillMeta.detectedTech.join(", ")} on ${p.prefillMeta.scannedDomain}.`
          : `Scanned ${p.prefillMeta?.scannedDomain || raw} and pre-populated matching fields.`,
      );
      await persistDraft(step, nextAnswers);
    } catch {
      setError(
        "Could not reach the website scanner. You can continue filling fields manually.",
      );
    } finally {
      setPrefilling(false);
    }
  }

  async function goToStep(targetStep: number) {
    const clamped = Math.max(
      0,
      Math.min(onboardingSteps.length - 1, targetStep),
    );
    if (clamped === step) return;
    await persistDraft(clamped, answers);
    setStep(clamped);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/onboard/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncMode?: "auto_applied" | "pending_review";
        submittedAt?: string;
        step?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        if (typeof data.step === "number") {
          setStep(data.step);
        }
        setError(
          data.error || "Please review the highlighted step and submit again.",
        );
        return;
      }
      setSubmittedResult({
        submittedAt: data.submittedAt || new Date().toISOString(),
        syncMode: data.syncMode || "auto_applied",
      });
      setEditingAfterSubmit(false);
      setSaveState("Submitted");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError(
        "Network error while submitting. Your draft is safe; please retry.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const displayName = answers.company.companyName.trim() || initial.clientName;
  const activeStepMeta = onboardingSteps[step];

  return (
    <div className="min-h-screen bg-[#F5F4F0] pb-20 text-[#181C1B]">
      <header className="apple-chrome sticky top-0 z-30">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
              <MarvozMark className="h-7 w-7" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#181C1B]">
                Marvoz.ai · Client GTM &amp; Growth Intake
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E9B87]">
                Prepared for {displayName}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="rounded-full border border-[#DCD9CF] bg-white px-3 py-1 font-mono text-[11px] text-[#555E5B]">
              {saveState}
            </span>
            {(!submittedResult || editingAfterSubmit) && (
              <button
                type="button"
                className="gtm-btn"
                disabled={saving || submitting}
                onClick={() => void persistDraft(step, answers)}
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving…" : "Save draft"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-8 sm:px-6">
        {submittedResult && !editingAfterSubmit ? (
          <section className="apple-card space-y-6 rounded-[24px] p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCD9CF] pb-5">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-[#143D32]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#6E9B87]">
                    Onboarding Received
                  </div>
                  <h1 className="mt-1 text-2xl font-bold text-[#181C1B]">
                    Thank you — {displayName}&rsquo;s GTM brief is with Marvoz
                  </h1>
                  <p className="mt-1.5 text-sm text-[#555E5B]">
                    Submitted on{" "}
                    {new Date(submittedResult.submittedAt).toLocaleString()}.{" "}
                    {submittedResult.syncMode === "pending_review"
                      ? "Your advisor has been notified to review these updates alongside your active campaign."
                      : "Your profile, ICP, paid growth setup, and handoff rules are now synced to your Marvoz campaign workspace."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="gtm-btn"
                onClick={() => {
                  setEditingAfterSubmit(true);
                  setStep(0);
                }}
              >
                Update answers
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#555E5B]">
                  Priority Offer
                </div>
                <div className="mt-1 text-sm font-semibold text-[#181C1B]">
                  {answers.company.primaryOffer}
                </div>
                <div className="mt-1 text-xs text-[#555E5B]">
                  {answers.company.website}
                </div>
              </div>
              <div className="rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#555E5B]">
                  Target ICP &amp; Geographies
                </div>
                <div className="mt-1 text-sm font-semibold text-[#181C1B]">
                  {answers.icp.targetIndustries}
                </div>
                <div className="mt-1 text-xs text-[#555E5B]">
                  {answers.icp.targetGeographies} · {answers.icp.decisionMakers}
                </div>
              </div>
              <div className="rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#555E5B]">
                  Handoff &amp; Paid Scope
                </div>
                <div className="mt-1 text-sm font-semibold text-[#181C1B]">
                  {answers.handoff.handoffOwnerName}
                </div>
                <div className="mt-1 text-xs text-[#555E5B]">
                  {answers.handoff.handoffOwnerEmail} ·{" "}
                  {answers.ads.adsScope === "outbound_first"
                    ? "Outbound first (ads planned later)"
                    : answers.ads.adsScope === "ads_only"
                      ? "Paid Ads focus"
                      : "Outbound + Paid Ads"}
                </div>
              </div>
            </div>

            <p className="text-xs text-[#555E5B]">
              Questions or additions? Reach us at{" "}
              <span className="font-semibold text-[#143D32]">
                {BRAND.SUPPORT_EMAIL}
              </span>{" "}
              or reopen this link anytime.
            </p>
          </section>
        ) : (
          <>
            <section className="apple-card rounded-[24px] p-6 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6E9B87]">
                    Step {step + 1} of {onboardingSteps.length} · Private Client
                    Intake
                  </div>
                  <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#181C1B] sm:text-3xl">
                    {activeStepMeta.title}
                  </h1>
                  <p className="mt-1.5 text-sm text-[#555E5B]">
                    {activeStepMeta.subtitle}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#6E9B87]/35 bg-[#143D32]/5 px-4 py-2.5 text-xs text-[#143D32]">
                  <strong>Private to {displayName}:</strong> Your commercial
                  numbers, exclusions, and ad notes are never shared with other
                  clients.
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                {onboardingSteps.map((s, idx) => {
                  const active = idx === step;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void goToStep(idx)}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] transition ${
                        active
                          ? "border-[#143D32] bg-[#143D32] font-semibold text-white"
                          : idx < step
                            ? "border-[#6E9B87]/40 bg-[#143D32]/5 font-medium text-[#143D32] hover:bg-[#143D32]/10"
                            : "border-[#DCD9CF] bg-white text-[#555E5B] hover:border-[#6E9B87]"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                          active
                            ? "bg-white/20 text-white"
                            : idx < step
                              ? "bg-[#143D32] text-white"
                              : "bg-[#F5F4F0] text-[#555E5B]"
                        }`}
                      >
                        {idx < step ? <Check className="h-3 w-3" /> : idx + 1}
                      </span>
                      <span className="truncate">{s.title}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <section className="apple-card space-y-6 rounded-[24px] p-6 sm:p-8">
              {step === 0 && (
                <>
                  <div className="rounded-2xl border border-[#6E9B87]/35 bg-[#F5F4F0]/80 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5 text-sm font-bold text-[#143D32]">
                          <Sparkles className="h-4 w-4" />
                          Smart Prefill from Website
                        </div>
                        <p className="mt-0.5 text-xs text-[#555E5B]">
                          Enter your official website below and Marvoz will
                          auto-detect your offerings, target ICP, compliance
                          markers, CRM, and ad pixels.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={prefilling}
                        onClick={() => void handlePrefill()}
                        className="gtm-btn primary"
                      >
                        {prefilling ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />{" "}
                            Scanning website…
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" /> Auto-fill from
                            website
                          </>
                        )}
                      </button>
                    </div>
                    <label className="mt-3 inline-flex items-center gap-2 text-xs text-[#555E5B]">
                      <input
                        type="checkbox"
                        className="accent-[#143D32]"
                        checked={replaceEdited}
                        onChange={(e) => setReplaceEdited(e.target.checked)}
                      />
                      Replace fields I already edited
                    </label>
                    {prefillMsg && (
                      <p
                        role="status"
                        className="mt-2 text-xs font-medium text-[#143D32]"
                      >
                        {prefillMsg}
                      </p>
                    )}
                    {answers.prefillMeta &&
                      answers.prefillMeta.detectedTech.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {answers.prefillMeta.detectedTech.map((tech) => (
                            <span
                              key={tech}
                              className="rounded-full border border-[#DCD9CF] bg-white px-2.5 py-0.5 font-mono text-[10px] text-[#181C1B]"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Company name *
                      <input
                        className={inputCls}
                        value={answers.company.companyName}
                        onChange={(e) =>
                          patchSection("company", {
                            companyName: e.target.value,
                          })
                        }
                        placeholder="Acme Engineering Pvt Ltd"
                      />
                    </label>
                    <label className={labelCls}>
                      Official website (HTTPS) *
                      <input
                        className={inputCls}
                        value={answers.company.website}
                        onChange={(e) =>
                          patchSection("company", { website: e.target.value })
                        }
                        placeholder="https://company.com"
                      />
                    </label>
                    <label className={labelCls}>
                      HQ &amp; delivery locations
                      <input
                        className={inputCls}
                        value={answers.company.hqLocation}
                        onChange={(e) =>
                          patchSection("company", {
                            hqLocation: e.target.value,
                          })
                        }
                        placeholder="Bengaluru, India · Delivery in US / EU"
                      />
                    </label>
                    <label className={labelCls}>
                      Team size &amp; engineering capacity
                      <input
                        className={inputCls}
                        value={answers.company.teamSize}
                        onChange={(e) =>
                          patchSection("company", { teamSize: e.target.value })
                        }
                        placeholder="e.g. 45 engineers"
                      />
                    </label>
                    <label className={labelCls}>
                      Primary industry / niche
                      <input
                        className={inputCls}
                        value={answers.company.industry}
                        onChange={(e) =>
                          patchSection("company", { industry: e.target.value })
                        }
                        placeholder="Embedded systems, industrial automation, SaaS..."
                      />
                    </label>
                    <label className={labelCls}>
                      Delivery / business model
                      <input
                        list="marvoz-engagement-models"
                        className={inputCls}
                        value={answers.company.engagementModel}
                        onChange={(e) =>
                          patchSection("company", {
                            engagementModel: e.target.value,
                          })
                        }
                        placeholder="Select or describe how you bill clients"
                      />
                      <datalist id="marvoz-engagement-models">
                        {engagementModels.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                    </label>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Priority product or service to grow first *
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.company.primaryOffer}
                        onChange={(e) =>
                          patchSection("company", {
                            primaryOffer: e.target.value,
                          })
                        }
                        placeholder="Which specific capability, product line, or service should Marvoz lead with?"
                      />
                    </label>
                    <label className={labelCls}>
                      Core business problem you solve
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.company.problemSolved}
                        onChange={(e) =>
                          patchSection("company", {
                            problemSolved: e.target.value,
                          })
                        }
                        placeholder="What urgent engineering, quality, or ROI bottleneck pushes buyers to act?"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                    <label className={labelCls}>
                      Average deal value
                      <input
                        className={inputCls}
                        value={answers.company.averageDealSize}
                        onChange={(e) =>
                          patchSection("company", {
                            averageDealSize: e.target.value,
                          })
                        }
                        placeholder="$35,000 / ₹25L"
                      />
                    </label>
                    <label className={labelCls}>
                      Minimum project size
                      <input
                        className={inputCls}
                        value={answers.company.minimumProjectSize}
                        onChange={(e) =>
                          patchSection("company", {
                            minimumProjectSize: e.target.value,
                          })
                        }
                        placeholder="$10,000+"
                      />
                    </label>
                    <label className={labelCls}>
                      Typical margin band
                      <input
                        className={inputCls}
                        value={answers.company.grossMarginPct}
                        onChange={(e) =>
                          patchSection("company", {
                            grossMarginPct: e.target.value,
                          })
                        }
                        placeholder="e.g. 40–55%"
                      />
                    </label>
                    <label className={labelCls}>
                      Typical sales cycle
                      <input
                        className={inputCls}
                        value={answers.company.salesCycleLength}
                        onChange={(e) =>
                          patchSection("company", {
                            salesCycleLength: e.target.value,
                          })
                        }
                        placeholder="e.g. 4–8 weeks"
                      />
                    </label>
                    <label className={labelCls}>
                      Monthly new-project capacity
                      <input
                        className={inputCls}
                        value={answers.company.monthlyCapacity}
                        onChange={(e) =>
                          patchSection("company", {
                            monthlyCapacity: e.target.value,
                          })
                        }
                        placeholder="e.g. 2–3 new projects/mo"
                      />
                    </label>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Target industries *
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.icp.targetIndustries}
                        onChange={(e) =>
                          patchSection("icp", {
                            targetIndustries: e.target.value,
                          })
                        }
                        placeholder="Industrial IoT, automotive Tier-1 suppliers, medical devices..."
                      />
                    </label>
                    <label className={labelCls}>
                      Target countries, regions &amp; time zones *
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.icp.targetGeographies}
                        onChange={(e) =>
                          patchSection("icp", {
                            targetGeographies: e.target.value,
                          })
                        }
                        placeholder="USA (Midwest/West Coast), DACH Germany, UK..."
                      />
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Target company size (headcount or revenue)
                      <input
                        className={inputCls}
                        value={answers.icp.companySizeBands}
                        onChange={(e) =>
                          patchSection("icp", {
                            companySizeBands: e.target.value,
                          })
                        }
                        placeholder="50–500 employees / $10M–$250M revenue"
                      />
                    </label>
                    <label className={labelCls}>
                      Economic / budget approver role
                      <input
                        className={inputCls}
                        value={answers.icp.economicBuyer}
                        onChange={(e) =>
                          patchSection("icp", { economicBuyer: e.target.value })
                        }
                        placeholder="VP Engineering, COO, Plant Director, CTO"
                      />
                    </label>
                  </div>
                  <label className={labelCls}>
                    Primary decision-makers &amp; champions (job titles) *
                    <textarea
                      rows={2}
                      className={inputCls}
                      value={answers.icp.decisionMakers}
                      onChange={(e) =>
                        patchSection("icp", { decisionMakers: e.target.value })
                      }
                      placeholder="Head of Test Engineering, Hardware Product Manager, Automation Lead"
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Technical qualifiers (stack, hardware, volume, robots,
                      certs)
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.icp.technicalQualifiers}
                        onChange={(e) =>
                          patchSection("icp", {
                            technicalQualifiers: e.target.value,
                          })
                        }
                        placeholder="Shipping custom PCBs / LoRaWAN gateways; multi-variant assembly lines..."
                      />
                    </label>
                    <label className={labelCls}>
                      Common procurement, IT, or onsite blockers
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.icp.procurementBlockers}
                        onChange={(e) =>
                          patchSection("icp", {
                            procurementBlockers: e.target.value,
                          })
                        }
                        placeholder="ITAR restrictions, onsite commissioning needs, NDA requirements..."
                      />
                    </label>
                  </div>

                  {answers.calibration.length > 0 && (
                    <div className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#143D32]">
                            Sample Buyer Calibration — Rate Example Accounts
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#555E5B]">
                            Tell Marvoz whether these candidate accounts match
                            your real buyers so we calibrate research before
                            outreach.
                          </p>
                        </div>
                        <span className="rounded-full border border-[#DCD9CF] bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#143D32]">
                          {
                            answers.calibration.filter(
                              (item) => item.verdict !== "unrated",
                            ).length
                          }
                          /{answers.calibration.length} rated
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {answers.calibration.map((sample) => (
                          <div
                            key={sample.id}
                            className="space-y-2.5 rounded-xl border border-[#DCD9CF] bg-white p-3.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-bold text-[#181C1B]">
                                    {sample.company}
                                  </span>
                                  {sample.website.startsWith("https://") && (
                                    <a
                                      href={sample.website}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#143D32] underline"
                                    >
                                      {sample.website.replace(
                                        /^https:\/\//,
                                        "",
                                      )}
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>
                                {sample.angle && (
                                  <p className="mt-0.5 text-xs text-[#555E5B]">
                                    {sample.angle}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {(
                                  [
                                    ["pursue", "Pursue"],
                                    ["maybe", "Maybe"],
                                    ["exclude", "Exclude"],
                                  ] as const
                                ).map(([verdict, label]) => {
                                  const active = sample.verdict === verdict;
                                  const activeStyle =
                                    verdict === "pursue"
                                      ? "border-[#143D32] bg-[#143D32] text-white"
                                      : verdict === "maybe"
                                        ? "border-amber-600 bg-amber-600 text-white"
                                        : "border-rose-700 bg-rose-700 text-white";
                                  return (
                                    <button
                                      key={verdict}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() =>
                                        updateCalibration(sample.id, {
                                          verdict:
                                            sample.verdict === verdict
                                              ? "unrated"
                                              : verdict,
                                        })
                                      }
                                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                        active
                                          ? activeStyle
                                          : "border-[#DCD9CF] bg-white text-[#181C1B] hover:border-[#6E9B87]"
                                      }`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <input
                              className="block w-full rounded-lg border border-[#DCD9CF] bg-[#F5F4F0]/40 px-3 py-1.5 text-xs text-[#181C1B] placeholder:text-[#555E5B]/60 focus:border-[#143D32] focus:bg-white focus:outline-none"
                              value={sample.reason}
                              onChange={(e) =>
                                updateCalibration(sample.id, {
                                  reason: e.target.value,
                                })
                              }
                              placeholder="1-line reason (e.g. Ideal fit, Wrong buyer size, Existing customer / competitor)"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {step === 2 && (
                <>
                  <label className={labelCls}>
                    Observable buying triggers &amp; timing signals
                    <textarea
                      rows={3}
                      className={inputCls}
                      value={answers.signals.buyingTriggers}
                      onChange={(e) =>
                        patchSection("signals", {
                          buyingTriggers: e.target.value,
                        })
                      }
                      placeholder="New product/board launch, FCC/CE cert hiring, plant expansion, trade shows (embedded world), RFP notices..."
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      What buyers use today instead of you (status quo)
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.signals.statusQuoAlternatives}
                        onChange={(e) =>
                          patchSection("signals", {
                            statusQuoAlternatives: e.target.value,
                          })
                        }
                        placeholder="Manual QA inspection, internal test engineers, legacy contract manufacturer..."
                      />
                    </label>
                    <label className={labelCls}>
                      Top 3–5 direct competitors (names or domains)
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.signals.topCompetitors}
                        onChange={(e) =>
                          patchSection("signals", {
                            topCompetitors: e.target.value,
                          })
                        }
                        placeholder="competitor1.com, competitor2.com..."
                      />
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Why buyers choose you over alternatives (unfair advantage)
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.signals.unfairAdvantage}
                        onChange={(e) =>
                          patchSection("signals", {
                            unfairAdvantage: e.target.value,
                          })
                        }
                        placeholder="Faster fixture turnaround, multi-angle vision accuracy, IP ownership..."
                      />
                    </label>
                    <label className={labelCls}>
                      Hard disqualifiers (accounts to exclude immediately)
                      <textarea
                        rows={3}
                        className={inputCls}
                        value={answers.signals.hardDisqualifiers}
                        onChange={(e) =>
                          patchSection("signals", {
                            hardDisqualifiers: e.target.value,
                          })
                        }
                        placeholder="Pure software startups, early pre-seed without hardware budget, defense..."
                      />
                    </label>
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <label className={labelCls}>
                    Best 2–3 case studies &amp; measurable outcomes
                    <textarea
                      rows={3}
                      className={inputCls}
                      value={answers.proof.caseStudies}
                      onChange={(e) =>
                        patchSection("proof", { caseStudies: e.target.value })
                      }
                      placeholder="Delivered automated calibration jig reducing board test time by 60% for US IoT maker..."
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Links to capability decks, portfolio, or technical sheets
                      <textarea
                        rows={2}
                        className={inputCls}
                        value={answers.proof.assetsLinks}
                        onChange={(e) =>
                          patchSection("proof", { assetsLinks: e.target.value })
                        }
                        placeholder="https://company.com/case-studies"
                      />
                    </label>
                    <label className={labelCls}>
                      Certifications &amp; compliance credentials
                      <input
                        className={inputCls}
                        value={answers.proof.certifications}
                        onChange={(e) =>
                          patchSection("proof", {
                            certifications: e.target.value,
                          })
                        }
                        placeholder="ISO 9001, IATF 16949, SOC 2, CE/FCC lab experience..."
                      />
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Client name / logo sharing rule
                      <select
                        className={inputCls}
                        value={answers.proof.shareableReferences}
                        onChange={(e) =>
                          patchSection("proof", {
                            shareableReferences: e.target.value,
                          })
                        }
                      >
                        <option value="Ask before naming clients publicly">
                          Ask before naming clients publicly
                        </option>
                        <option value="Approved public case studies & logos only">
                          Approved public case studies &amp; logos only
                        </option>
                        <option value="Keep client names anonymized in outreach">
                          Keep client names anonymized in outreach
                        </option>
                      </select>
                    </label>
                    <label className={labelCls}>
                      Preferred outreach &amp; ad brand voice
                      <select
                        className={inputCls}
                        value={answers.proof.brandVoice}
                        onChange={(e) =>
                          patchSection("proof", { brandVoice: e.target.value })
                        }
                      >
                        {brandVoiceOptions.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Executive &amp; company LinkedIn URLs
                      <textarea
                        rows={2}
                        className={inputCls}
                        value={answers.proof.execLinkedInUrls}
                        onChange={(e) =>
                          patchSection("proof", {
                            execLinkedInUrls: e.target.value,
                          })
                        }
                        placeholder="https://www.linkedin.com/company/..."
                      />
                    </label>
                    <label className={labelCls}>
                      Claims, guarantees, or competitors never to mention
                      <textarea
                        rows={2}
                        className={inputCls}
                        value={answers.proof.messagingTaboos}
                        onChange={(e) =>
                          patchSection("proof", {
                            messagingTaboos: e.target.value,
                          })
                        }
                        placeholder="Never promise fixed delivery timelines before BOM review..."
                      />
                    </label>
                  </div>
                </>
              )}

              {step === 4 && (
                <>
                  <div>
                    <div className={labelCls}>Paid acquisition scope</div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-3">
                      {(
                        [
                          [
                            "outbound_and_ads",
                            "Outbound + Paid Ads",
                            "Run targeted account outreach alongside LinkedIn/Search ads.",
                          ],
                          [
                            "ads_only",
                            "Paid Ads Focus",
                            "Prioritize high-intent search, LinkedIn ABM, and retargeting.",
                          ],
                          [
                            "outbound_first",
                            "Outbound First — Ads Later",
                            "Start with direct buyer research; capture pixels for Phase 2.",
                          ],
                        ] as [AdsScope, string, string][]
                      ).map(([scopeVal, title, desc]) => {
                        const selected = answers.ads.adsScope === scopeVal;
                        return (
                          <button
                            key={scopeVal}
                            type="button"
                            onClick={() =>
                              patchSection("ads", { adsScope: scopeVal })
                            }
                            className={`rounded-2xl border p-4 text-left transition ${
                              selected
                                ? "border-[#143D32] bg-[#143D32] text-white"
                                : "border-[#DCD9CF] bg-white hover:border-[#6E9B87]"
                            }`}
                          >
                            <div className="text-sm font-bold">{title}</div>
                            <div
                              className={`mt-1 text-xs ${
                                selected ? "text-white/85" : "text-[#555E5B]"
                              }`}
                            >
                              {desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {answers.ads.adsScope !== "outbound_first" && (
                    <>
                      <div>
                        <div className={labelCls}>Paid channels to test</div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {paidChannelOptions.map((ch) => (
                            <label
                              key={ch}
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DCD9CF] bg-white px-3.5 py-2.5 text-xs font-medium hover:border-[#6E9B87]"
                            >
                              <input
                                type="checkbox"
                                className="accent-[#143D32]"
                                checked={answers.ads.channels.includes(ch)}
                                onChange={() =>
                                  patchSection("ads", {
                                    channels: toggleTag(
                                      answers.ads.channels,
                                      ch,
                                    ),
                                  })
                                }
                              />
                              <span>{ch}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-3">
                        <label className={labelCls}>
                          Monthly paid ad budget (media spend)
                          <input
                            className={inputCls}
                            value={answers.ads.monthlyAdBudget}
                            onChange={(e) =>
                              patchSection("ads", {
                                monthlyAdBudget: e.target.value,
                              })
                            }
                            placeholder="₹50,000 / $1,500 per month"
                          />
                        </label>
                        <label className={labelCls}>
                          Target CPL / CPA or ROAS benchmark
                          <input
                            className={inputCls}
                            value={answers.ads.targetCplOrRoas}
                            onChange={(e) =>
                              patchSection("ads", {
                                targetCplOrRoas: e.target.value,
                              })
                            }
                            placeholder="e.g. Under $250 per qualified enquiry"
                          />
                        </label>
                        <label className={labelCls}>
                          Ad account &amp; billing ownership
                          <input
                            className={inputCls}
                            value={answers.ads.adAccountAccess}
                            onChange={(e) =>
                              patchSection("ads", {
                                adAccountAccess: e.target.value,
                              })
                            }
                            placeholder="Existing LinkedIn/Google Ads account or new"
                          />
                        </label>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className={labelCls}>
                          High-intent buyer search terms / keywords
                          <textarea
                            rows={3}
                            className={inputCls}
                            value={answers.ads.highIntentKeywords}
                            onChange={(e) =>
                              patchSection("ads", {
                                highIntentKeywords: e.target.value,
                              })
                            }
                            placeholder="automated PCB test fixture vendor, robotic visual inspection OEM..."
                          />
                        </label>
                        <label className={labelCls}>
                          Negative keywords / irrelevant searches to block
                          <textarea
                            rows={3}
                            className={inputCls}
                            value={answers.ads.negativeKeywords}
                            onChange={(e) =>
                              patchSection("ads", {
                                negativeKeywords: e.target.value,
                              })
                            }
                            placeholder="jobs, DIY, hobbyist, free software, training course..."
                          />
                        </label>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className={labelCls}>
                          Landing pages or lead magnets (calculators,
                          whitepapers, RFQ)
                          <textarea
                            rows={2}
                            className={inputCls}
                            value={answers.ads.landingPagesAndMagnets}
                            onChange={(e) =>
                              patchSection("ads", {
                                landingPagesAndMagnets: e.target.value,
                              })
                            }
                            placeholder="https://company.com/request-quote"
                          />
                        </label>
                        <label className={labelCls}>
                          Available ad creative (demo videos, hardware photos,
                          CAD renders)
                          <textarea
                            rows={2}
                            className={inputCls}
                            value={answers.ads.creativeAssets}
                            onChange={(e) =>
                              patchSection("ads", {
                                creativeAssets: e.target.value,
                              })
                            }
                            placeholder="2 demo videos + Google Drive folder of machine photos"
                          />
                        </label>
                      </div>
                    </>
                  )}

                  <div>
                    <div className={labelCls}>
                      Installed analytics &amp; conversion pixels (auto-checked
                      if detected)
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {pixelOptions.map((px) => (
                        <label
                          key={px}
                          className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DCD9CF] bg-white px-3.5 py-2.5 text-xs font-medium hover:border-[#6E9B87]"
                        >
                          <input
                            type="checkbox"
                            className="accent-[#143D32]"
                            checked={answers.ads.installedPixels.includes(px)}
                            onChange={() =>
                              patchSection("ads", {
                                installedPixels: toggleTag(
                                  answers.ads.installedPixels,
                                  px,
                                ),
                              })
                            }
                          />
                          <span>{px}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {step === 5 && (
                <>
                  <div>
                    <div className={labelCls}>Approved outbound channels</div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {outboundChannelOptions.map((ch) => (
                        <label
                          key={ch}
                          className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DCD9CF] bg-white px-3.5 py-2.5 text-xs font-medium hover:border-[#6E9B87]"
                        >
                          <input
                            type="checkbox"
                            className="accent-[#143D32]"
                            checked={answers.outbound.approvedChannels.includes(
                              ch,
                            )}
                            onChange={() =>
                              patchSection("outbound", {
                                approvedChannels: toggleTag(
                                  answers.outbound.approvedChannels,
                                  ch,
                                ),
                              })
                            }
                          />
                          <span>{ch}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className={labelCls}>
                    Outreach sender preference
                    <select
                      className={inputCls}
                      value={answers.outbound.senderPreference}
                      onChange={(e) =>
                        patchSection("outbound", {
                          senderPreference: e.target
                            .value as IntakeAnswers["outbound"]["senderPreference"],
                        })
                      }
                    >
                      <option value="marvoz_intro">
                        Marvoz advisor reaches out and introduces us upon buyer
                        consent
                      </option>
                      <option value="dedicated_domain">
                        Dedicated outreach domain configured with our brand
                      </option>
                      <option value="client_mailbox">
                        Send directly from our team&rsquo;s approved mailbox
                      </option>
                    </select>
                  </label>

                  <label className={labelCls}>
                    Existing accounts, partners, &amp; do-not-contact exclusions
                    <textarea
                      rows={4}
                      className={inputCls}
                      value={answers.outbound.exclusions}
                      onChange={(e) =>
                        patchSection("outbound", { exclusions: e.target.value })
                      }
                      placeholder="List company names or domains (comma or line separated) that Marvoz must NOT contact, or write None."
                    />
                  </label>

                  <div className="space-y-2.5 rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#143D32]">
                          Bulk Exclusions CSV / CRM Paste Importer
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#555E5B]">
                          Paste Excel/CRM columns or upload a CSV/TSV file.
                          Corporate domains are extracted and deduplicated
                          automatically; personal webmail domains are ignored.
                        </p>
                      </div>
                      <label className="gtm-btn cursor-pointer text-xs">
                        <Upload className="h-3.5 w-3.5" />
                        Upload CSV / TSV
                        <input
                          type="file"
                          accept=".csv,.tsv,.txt"
                          className="sr-only"
                          onChange={(e) =>
                            void onCsvFileChange(e, handleExclusionImport)
                          }
                        />
                      </label>
                    </div>
                    <textarea
                      rows={3}
                      className={inputCls}
                      value={exclusionImportText}
                      onChange={(e) => setExclusionImportText(e.target.value)}
                      placeholder={
                        "Company,Website,Contact Email\nAcme Robotics,https://acmerobotics.com,sales@acmerobotics.com"
                      }
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={!exclusionImportText.trim()}
                        onClick={() =>
                          handleExclusionImport(exclusionImportText)
                        }
                        className="gtm-btn text-xs"
                      >
                        Extract &amp; merge exclusions
                      </button>
                      {exclusionImportNote && (
                        <span className="text-xs font-medium text-[#143D32]">
                          {exclusionImportNote}
                        </span>
                      )}
                    </div>
                  </div>

                  <label className={labelCls}>
                    Dormant enquiries &amp; past proposal reactivation rules
                    <textarea
                      rows={2}
                      className={inputCls}
                      value={answers.outbound.dormantLeadsPolicy}
                      onChange={(e) =>
                        patchSection("outbound", {
                          dormantLeadsPolicy: e.target.value,
                        })
                      }
                      placeholder="e.g. Unconverted enquiries older than 90 days are eligible after client list check"
                    />
                  </label>

                  <div className="space-y-3 rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#143D32]">
                          Dormant Leads &amp; Trade Show Contacts Vault
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#555E5B]">
                          Import past enquiries, lost proposals, or exhibition
                          badge scans (columns: Company, Website, Contact Name,
                          Contact Email, Source, Note).
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full border border-[#DCD9CF] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#555E5B]">
                          {answers.outbound.dormantLeads.length}/250
                        </span>
                        <label className="gtm-btn cursor-pointer text-xs">
                          <Upload className="h-3.5 w-3.5" />
                          Upload CSV / TSV
                          <input
                            type="file"
                            accept=".csv,.tsv,.txt"
                            className="sr-only"
                            onChange={(e) =>
                              void onCsvFileChange(e, handleDormantImport)
                            }
                          />
                        </label>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      className={inputCls}
                      value={dormantImportText}
                      onChange={(e) => setDormantImportText(e.target.value)}
                      placeholder={
                        "Company,Website,Contact Name,Contact Email,Source,Note\nMonnit,https://monnit.com,Jane Doe,jane@monnit.com,Embedded World 2026,Requested test jig quote in Q2"
                      }
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!dormantImportText.trim()}
                          onClick={() => handleDormantImport(dormantImportText)}
                          className="gtm-btn text-xs"
                        >
                          Import dormant leads
                        </button>
                        {answers.outbound.dormantLeads.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              patchSection("outbound", { dormantLeads: [] })
                            }
                            className="gtm-btn text-xs text-rose-700"
                          >
                            Clear all
                          </button>
                        )}
                      </div>
                      {dormantImportNote && (
                        <span className="text-xs font-medium text-[#143D32]">
                          {dormantImportNote}
                        </span>
                      )}
                    </div>

                    {answers.outbound.dormantLeads.length > 0 && (
                      <div className="max-h-60 overflow-auto rounded-xl border border-[#DCD9CF] bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#DCD9CF] bg-[#F5F4F0]/80 text-[11px] font-semibold text-[#555E5B]">
                            <tr>
                              <th className="px-3 py-2">Company</th>
                              <th className="px-3 py-2">Contact</th>
                              <th className="px-3 py-2">Source / Note</th>
                              <th className="px-3 py-2 text-right">Remove</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#DCD9CF]/60">
                            {answers.outbound.dormantLeads.map((lead) => (
                              <tr key={lead.id}>
                                <td className="px-3 py-2">
                                  <div className="font-semibold text-[#181C1B]">
                                    {lead.company}
                                  </div>
                                  {lead.website && (
                                    <div className="font-mono text-[10px] text-[#555E5B]">
                                      {lead.website.replace(/^https:\/\//, "")}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  <div>{lead.contactName || "—"}</div>
                                  {lead.contactEmail && (
                                    <div className="font-mono text-[10px] text-[#555E5B]">
                                      {lead.contactEmail}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-[#555E5B]">
                                  {[lead.source, lead.note]
                                    .filter(Boolean)
                                    .join(" · ") || "—"}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    aria-label={`Remove ${lead.company}`}
                                    onClick={() =>
                                      patchSection("outbound", {
                                        dormantLeads:
                                          answers.outbound.dormantLeads.filter(
                                            (item) => item.id !== lead.id,
                                          ),
                                      })
                                    }
                                    className="inline-flex rounded p-1 text-[#555E5B] hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {step === 6 && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Technical / sales handoff contact name &amp; role *
                      <input
                        className={inputCls}
                        value={answers.handoff.handoffOwnerName}
                        onChange={(e) =>
                          patchSection("handoff", {
                            handoffOwnerName: e.target.value,
                          })
                        }
                        placeholder="Asha Verma — VP Engineering"
                      />
                    </label>
                    <label className={labelCls}>
                      Handoff work email *
                      <input
                        type="email"
                        className={inputCls}
                        value={answers.handoff.handoffOwnerEmail}
                        onChange={(e) =>
                          patchSection("handoff", {
                            handoffOwnerEmail: e.target.value,
                          })
                        }
                        placeholder="asha@company.com"
                      />
                    </label>
                    <label className={labelCls}>
                      WhatsApp / direct phone for urgent buyer intros
                      <input
                        className={inputCls}
                        value={answers.handoff.handoffOwnerPhone}
                        onChange={(e) =>
                          patchSection("handoff", {
                            handoffOwnerPhone: e.target.value,
                          })
                        }
                        placeholder="+91 98..."
                      />
                    </label>
                    <label className={labelCls}>
                      Calendar booking link (HTTPS, optional)
                      <input
                        className={inputCls}
                        value={answers.handoff.bookingUrl}
                        onChange={(e) =>
                          patchSection("handoff", {
                            bookingUrl: e.target.value,
                          })
                        }
                        placeholder="https://cal.com/your-team/intro"
                      />
                    </label>
                    <label className={labelCls}>
                      CRM or pipeline tool used
                      <select
                        className={inputCls}
                        value={answers.handoff.crmUsed}
                        onChange={(e) =>
                          patchSection("handoff", { crmUsed: e.target.value })
                        }
                      >
                        {crmOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={labelCls}>
                      Expected response SLA after an introduction
                      <select
                        className={inputCls}
                        value={answers.handoff.responseSla}
                        onChange={(e) =>
                          patchSection("handoff", {
                            responseSla: e.target.value,
                          })
                        }
                      >
                        {slaOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className={labelCls}>
                    Lead qualification &amp; duplicate-check rule
                    <textarea
                      rows={3}
                      className={inputCls}
                      value={answers.handoff.qualificationRule}
                      onChange={(e) =>
                        patchSection("handoff", {
                          qualificationRule: e.target.value,
                        })
                      }
                    />
                  </label>
                </>
              )}

              {step === 7 && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelCls}>
                      Preferred engagement structure
                      <select
                        className={inputCls}
                        value={answers.commercial.preferredModel}
                        onChange={(e) =>
                          patchSection("commercial", {
                            preferredModel: e.target
                              .value as IntakeAnswers["commercial"]["preferredModel"],
                          })
                        }
                      >
                        <option value="pay_per_qualified_lead">
                          Pay per qualified project introduction
                        </option>
                        <option value="monthly_retainer">
                          Monthly managed GTM retainer
                        </option>
                        <option value="hybrid_base_plus_lead">
                          Hybrid (monthly base credited against qualified leads)
                        </option>
                      </select>
                    </label>
                    <label className={labelCls}>
                      Proposed fee per lead or monthly retainer target
                      <input
                        className={inputCls}
                        value={answers.commercial.proposedFeeOrRetainer}
                        onChange={(e) =>
                          patchSection("commercial", {
                            proposedFeeOrRetainer: e.target.value,
                          })
                        }
                        placeholder="e.g. ₹15,000/qualified intro or ₹90,000/month"
                      />
                    </label>
                    <label className={labelCls}>
                      Approved monthly operating / data / ad-test ceiling
                      <input
                        className={inputCls}
                        value={answers.commercial.monthlyOperatingCap}
                        onChange={(e) =>
                          patchSection("commercial", {
                            monthlyOperatingCap: e.target.value,
                          })
                        }
                        placeholder="e.g. ₹5,000 research/tools + ₹50,000 media spend"
                      />
                    </label>
                    <label className={labelCls}>
                      Billing / GST / invoice contact
                      <input
                        className={inputCls}
                        value={answers.commercial.billingContact}
                        onChange={(e) =>
                          patchSection("commercial", {
                            billingContact: e.target.value,
                          })
                        }
                        placeholder="accounts@company.com · Legal entity name"
                      />
                    </label>
                  </div>

                  <label className={labelCls}>
                    Additional kickoff notes or priority deadlines (e.g.
                    upcoming trade show)
                    <textarea
                      rows={3}
                      className={inputCls}
                      value={answers.commercial.kickoffNotes}
                      onChange={(e) =>
                        patchSection("commercial", {
                          kickoffNotes: e.target.value,
                        })
                      }
                      placeholder="Preparing for embedded world Nuremberg, priority US states, etc."
                    />
                  </label>

                  <div className="rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]/70 p-4 sm:p-5">
                    <label className={labelCls}>
                      Your full name &amp; title *
                      <input
                        className={inputCls}
                        value={answers.commercial.submitterName}
                        onChange={(e) =>
                          patchSection("commercial", {
                            submitterName: e.target.value,
                          })
                        }
                        placeholder="Ravi Kumar, Co-founder & CEO"
                      />
                    </label>
                    <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#181C1B]">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-[#143D32]"
                        checked={answers.commercial.authorizedSignoff}
                        onChange={(e) =>
                          patchSection("commercial", {
                            authorizedSignoff: e.target.checked,
                          })
                        }
                      />
                      <span>
                        I authorize Marvoz to use this brief to research target
                        buyer accounts, configure lead qualification rules,
                        prepare outreach/ad drafts for approval, and route
                        permissioned buyer introductions.
                      </span>
                    </label>
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCD9CF] pt-5">
                <button
                  type="button"
                  className="gtm-btn"
                  disabled={step === 0 || saving || submitting}
                  onClick={() => void goToStep(step - 1)}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  {step < onboardingSteps.length - 1 ? (
                    <button
                      type="button"
                      className="gtm-btn primary"
                      disabled={saving || submitting}
                      onClick={() => void goToStep(step + 1)}
                    >
                      {saving ? "Saving…" : "Save & Continue"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="gtm-btn primary"
                      disabled={saving || submitting}
                      onClick={() => void handleSubmit()}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />{" "}
                          Submitting…
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Submit
                          Onboarding to Marvoz
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
