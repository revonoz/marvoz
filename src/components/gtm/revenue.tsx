"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "@/lib/gtm/model";
import type {
  GatewayStatus,
  ReportExportPayload,
  RevenueSummaryResult,
} from "@/lib/gtm/revenue";

type TabKey = "analytics" | "reports" | "billing_ops" | "costs" | "gateway";

type LineItemDraft = {
  description: string;
  quantity: string;
  unitPrice: string;
};

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString("en-IN")}`;
}

function formatCurrency(amount: number, currency = "INR"): string {
  if (currency === "USD") {
    const sign = amount < 0 ? "-" : "";
    return `${sign}$${Math.abs(Math.round(amount)).toLocaleString("en-US")}`;
  }
  return formatInr(amount);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function plusDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function triggerDownload(payload: ReportExportPayload): void {
  const blob = new Blob([payload.content], { type: payload.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = payload.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function statusPillClass(status: string): string {
  const s = status.toLowerCase();
  if (
    s === "paid" ||
    s === "completed" ||
    s === "published" ||
    s === "active"
  ) {
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
  }
  if (
    s === "overdue" ||
    s === "renewal_due" ||
    s === "failed" ||
    s === "void" ||
    s === "cancelled"
  ) {
    return "bg-rose-50 text-rose-800 border-rose-200";
  }
  if (
    s === "issued" ||
    s === "partially_paid" ||
    s === "pending" ||
    s === "paused"
  ) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-[var(--surface-muted)] text-[var(--text-muted)] border-[var(--border)]";
}

export default function RevenuePanel({
  campaign,
  role,
  service,
  items,
  busy,
  run,
  go,
}: PanelProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<TabKey>("analytics");
  const [summary, setSummary] = useState<RevenueSummaryResult | null>(null);
  const [notice, setNotice] = useState<string>("");
  const [localError, setLocalError] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");

  // Guard initial summary fetch per client to avoid refresh loops
  const loadedClientRef = useRef<string>("");

  const reports = useMemo(
    () =>
      items
        .filter((i) => i.kind === "report")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [items],
  );
  const schedules = useMemo(
    () => items.filter((i) => i.kind === "report_schedule"),
    [items],
  );
  const retainers = useMemo(
    () =>
      isAdmin
        ? items
            .filter((i) => i.kind === "retainer")
            .sort((a, b) => a.due.localeCompare(b.due))
        : [],
    [items, isAdmin],
  );
  const invoices = useMemo(
    () =>
      isAdmin
        ? items
            .filter((i) => i.kind === "invoice")
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [items, isAdmin],
  );
  const payments = useMemo(
    () =>
      isAdmin
        ? items
            .filter((i) => i.kind === "payment")
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [items, isAdmin],
  );
  const expenses = useMemo(
    () =>
      isAdmin
        ? items
            .filter((i) => i.kind === "expense")
            .sort((a, b) =>
              asStr(b.data.date, b.due).localeCompare(
                asStr(a.data.date, a.due),
              ),
            )
        : [],
    [items, isAdmin],
  );
  const billingItem = useMemo(
    () => (isAdmin ? items.find((i) => i.kind === "billing") ?? null : null),
    [items, isAdmin],
  );

  // Report generation & editing state
  const [reportPeriod, setReportPeriod] = useState<
    "weekly" | "monthly" | "custom"
  >("weekly");
  const [reportStart, setReportStart] = useState<string>("");
  const [reportEnd, setReportEnd] = useState<string>("");
  const [reportTitle, setReportTitle] = useState<string>("");
  const [reportSummaryText, setReportSummaryText] = useState<string>("");
  const [reportHighlights, setReportHighlights] = useState<string>("");
  const [reportNextSteps, setReportNextSteps] = useState<string>("");
  const [reportPublishNow, setReportPublishNow] = useState<boolean>(false);
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [editReportTitle, setEditReportTitle] = useState<string>("");
  const [editReportText, setEditReportText] = useState<string>("");

  // Schedule form state
  const [schedCadence, setSchedCadence] = useState<"weekly" | "monthly">(
    "weekly",
  );
  const [schedDayOfWeek, setSchedDayOfWeek] = useState<number>(1);
  const [schedDayOfMonth, setSchedDayOfMonth] = useState<number>(1);
  const [schedHourUtc, setSchedHourUtc] = useState<number>(9);
  const [schedAutoPublish, setSchedAutoPublish] = useState<boolean>(false);

  // Retainer form state (Admin)
  const [retTitle, setRetTitle] = useState<string>("");
  const [retCadence, setRetCadence] = useState<
    "monthly" | "quarterly" | "annual" | "milestone"
  >("monthly");
  const [retAmount, setRetAmount] = useState<string>("90000");
  const [retCurrency, setRetCurrency] = useState<"INR" | "USD">("INR");
  const [retStartDate, setRetStartDate] = useState<string>(() => todayIso());
  const [retRenewalDate, setRetRenewalDate] = useState<string>(() =>
    plusDaysIso(30),
  );
  const [retIncludedHours, setRetIncludedHours] = useState<string>("40");
  const [retAutoDraft, setRetAutoDraft] = useState<boolean>(true);
  const [retScope, setRetScope] = useState<string>("");

  // Invoice form state (Admin)
  const [invTitle, setInvTitle] = useState<string>("");
  const [invRetainerId, setInvRetainerId] = useState<string>("");
  const [invIssueDate, setInvIssueDate] = useState<string>(() => todayIso());
  const [invDueDate, setInvDueDate] = useState<string>(() => plusDaysIso(15));
  const [invTaxRate, setInvTaxRate] = useState<string>("18");
  const [invCurrency, setInvCurrency] = useState<"INR" | "USD">("INR");
  const [invNotes, setInvNotes] = useState<string>("");
  const [invLines, setInvLines] = useState<LineItemDraft[]>([
    { description: "Managed GTM Service Retainer", quantity: "1", unitPrice: "90000" },
  ]);

  // Payment recording & gateway link state (Admin)
  const [payInvoiceId, setPayInvoiceId] = useState<string>("");
  const [payAmount, setPayAmount] = useState<string>("");
  const [payMethod, setPayMethod] = useState<
    "bank_transfer" | "upi" | "wire" | "cheque" | "stripe" | "razorpay" | "other"
  >("bank_transfer");
  const [payReference, setPayReference] = useState<string>("");
  const [payDate, setPayDate] = useState<string>(() => todayIso());
  const [payNotes, setPayNotes] = useState<string>("");
  const [gwInvoiceId, setGwInvoiceId] = useState<string>("");
  const [gwCustomerName, setGwCustomerName] = useState<string>("");
  const [gwCustomerEmail, setGwCustomerEmail] = useState<string>("");
  const [gwSuccessUrl, setGwSuccessUrl] = useState<string>("");
  const [gwCancelUrl, setGwCancelUrl] = useState<string>("");
  const [gwConfirm, setGwConfirm] = useState<boolean>(false);

  // Expense & time form state (Admin)
  const [expTitle, setExpTitle] = useState<string>("");
  const [expCategory, setExpCategory] = useState<
    "time" | "vendor" | "media" | "tool" | "contractor" | "other"
  >("time");
  const [expDate, setExpDate] = useState<string>(() => todayIso());
  const [expAmount, setExpAmount] = useState<string>("0");
  const [expHours, setExpHours] = useState<string>("2");
  const [expHourlyRate, setExpHourlyRate] = useState<string>("2500");
  const [expStaffName, setExpStaffName] = useState<string>("");
  const [expVendor, setExpVendor] = useState<string>("");
  const [expTargetId, setExpTargetId] = useState<string>("");
  const [expBillable, setExpBillable] = useState<boolean>(true);
  const [expNotes, setExpNotes] = useState<string>("");

  // Billing & Gateway config state (Admin)
  const [cfgProvider, setCfgProvider] = useState<"none" | "stripe" | "razorpay">(
    "none",
  );
  const [cfgMode, setCfgMode] = useState<"test" | "live">("test");
  const [cfgCurrency, setCfgCurrency] = useState<"INR" | "USD">("INR");
  const [cfgTaxRate, setCfgTaxRate] = useState<string>("18");
  const [cfgTermsDays, setCfgTermsDays] = useState<string>("15");
  const [cfgUsdInr, setCfgUsdInr] = useState<string>("84");
  const [cfgEntity, setCfgEntity] = useState<string>("Marvoz Advisory");
  const [cfgGstin, setCfgGstin] = useState<string>("");
  const [cfgBankDetails, setCfgBankDetails] = useState<string>("");
  const [cfgStripeKey, setCfgStripeKey] = useState<string>("");
  const [cfgRzpId, setCfgRzpId] = useState<string>("");
  const [cfgRzpSecret, setCfgRzpSecret] = useState<string>("");

  async function exec(
    action: string,
    payload?: unknown,
    options: { refreshSummary?: boolean; successMessage?: string } = {},
  ): Promise<unknown> {
    setLocalError("");
    setNotice("");
    try {
      const result = await run(action, payload);
      if (options.successMessage) {
        setNotice(options.successMessage);
      }
      if (options.refreshSummary) {
        try {
          const fresh = (await run("summary", {
            startDate: startDate || undefined,
            endDate: endDate || undefined,
          })) as RevenueSummaryResult;
          setSummary(fresh);
        } catch {
          // Non-fatal follow-up refresh error
        }
      }
      return result;
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Action failed.");
      return null;
    }
  }

  useEffect(() => {
    if (!isAdmin && tab !== "analytics" && tab !== "reports") {
      setTab("analytics");
    }
  }, [isAdmin, tab]);

  useEffect(() => {
    if (loadedClientRef.current === campaign.id) return;
    loadedClientRef.current = campaign.id;
    let active = true;
    run("summary", {})
      .then((res) => {
        if (active && res && typeof res === "object") {
          setSummary(res as RevenueSummaryResult);
        }
      })
      .catch((err) => {
        if (active) {
          setLocalError(
            err instanceof Error ? err.message : "Failed to load summary.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [campaign.id, run]);

  useEffect(() => {
    if (!billingItem) return;
    const p = asStr(billingItem.data.provider, "none");
    setCfgProvider(
      p === "stripe" || p === "razorpay" ? p : "none",
    );
    setCfgMode(asStr(billingItem.data.mode, "test") === "live" ? "live" : "test");
    setCfgCurrency(
      asStr(billingItem.data.currency, "INR") === "USD" ? "USD" : "INR",
    );
    setCfgTaxRate(String(asNum(billingItem.data.taxRate, 18)));
    setCfgTermsDays(String(asNum(billingItem.data.paymentTermsDays, 15)));
    setCfgUsdInr(String(asNum(billingItem.data.usdToInrRate, 84)));
    setCfgEntity(asStr(billingItem.data.billingEntity, "Marvoz Advisory"));
    setCfgGstin(asStr(billingItem.data.gstin, ""));
    setCfgBankDetails(asStr(billingItem.data.bankDetails, ""));
  }, [billingItem]);

  const analytics = summary?.analytics ?? null;
  const profitability = isAdmin ? summary?.profitability ?? null : null;
  const usageSummary = isAdmin ? summary?.usageSummary ?? null : null;
  const gatewayStatus: GatewayStatus | null = isAdmin
    ? summary?.gatewayStatus ?? null
    : null;

  const openInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.status === "issued" ||
          inv.status === "partially_paid" ||
          inv.status === "overdue",
      ),
    [invoices],
  );

  async function refreshSummary(filterStart = startDate, filterEnd = endDate) {
    const res = (await exec("summary", {
      startDate: filterStart || undefined,
      endDate: filterEnd || undefined,
    })) as RevenueSummaryResult | null;
    if (res) {
      setSummary(res);
      setNotice("Analytics refreshed.");
    }
  }

  async function handleGenerateReport(e: React.FormEvent) {
    e.preventDefault();
    const highlights = reportHighlights
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const nextSteps = reportNextSteps
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await exec(
      "report",
      {
        period: reportPeriod,
        startDate: reportStart || undefined,
        endDate: reportEnd || undefined,
        title: reportTitle.trim() || undefined,
        executiveSummary: reportSummaryText.trim() || undefined,
        highlights: highlights.length ? highlights : undefined,
        nextSteps: nextSteps.length ? nextSteps : undefined,
        publish: reportPublishNow,
      },
      {
        successMessage: reportPublishNow
          ? "Client-safe report generated and published."
          : "Client-safe report draft created.",
      },
    );
    if (res) {
      setReportTitle("");
      setReportSummaryText("");
      setReportHighlights("");
      setReportNextSteps("");
    }
  }

  async function handleExportReport(
    reportId: string,
    format: "markdown" | "csv" | "json",
  ) {
    const res = (await exec("export_report", {
      id: reportId,
      format,
    })) as ReportExportPayload | null;
    if (res?.content !== undefined) {
      triggerDownload(res);
      setNotice(`Exported ${res.filename}`);
    }
  }

  async function handleExportLedger(
    scope:
      | "invoices"
      | "payments"
      | "retainers"
      | "expenses"
      | "profitability",
    format: "csv" | "json",
  ) {
    const res = (await exec("export_ledger", {
      scope,
      format,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    })) as ReportExportPayload | null;
    if (res?.content !== undefined) {
      triggerDownload(res);
      setNotice(`Exported ${res.filename}`);
    }
  }

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    await exec(
      "save_schedule",
      {
        cadence: schedCadence,
        dayOfWeek: schedDayOfWeek,
        dayOfMonth: schedDayOfMonth,
        hourUtc: schedHourUtc,
        autoPublish: isAdmin ? schedAutoPublish : false,
        enabled: true,
      },
      { successMessage: "Report schedule saved." },
    );
  }

  async function handleSaveRetainer(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "save_retainer",
      {
        title: retTitle.trim(),
        serviceMode: service.mode,
        cadence: retCadence,
        amount: Math.max(0, Math.round(Number(retAmount) || 0)),
        currency: retCurrency,
        startDate: retStartDate,
        renewalDate: retRenewalDate,
        billingDay: Number(retStartDate.slice(8, 10)) || 1,
        autoDraftInvoice: retAutoDraft,
        includedHours: Math.max(0, Number(retIncludedHours) || 0),
        status: "active",
        scopeSummary: retScope.trim(),
        notes: "",
      },
      { refreshSummary: true, successMessage: "Retainer saved." },
    );
    if (res) {
      setRetTitle("");
      setRetScope("");
    }
  }

  async function handleSaveInvoice(e: React.FormEvent) {
    e.preventDefault();
    const parsedLines = invLines
      .map((l) => ({
        description: l.description.trim(),
        quantity: Number(l.quantity) || 0,
        unitPrice: Number(l.unitPrice) || 0,
      }))
      .filter((l) => l.description && l.quantity > 0);
    if (parsedLines.length === 0) {
      setLocalError("Add at least one valid invoice line item.");
      return;
    }
    const res = await exec(
      "save_invoice",
      {
        title: invTitle.trim() || "Service Invoice",
        retainerId: invRetainerId || undefined,
        serviceMode: service.mode,
        issueDate: invIssueDate,
        dueDate: invDueDate,
        taxRate: Math.max(0, Number(invTaxRate) || 0),
        currency: invCurrency,
        lineItems: parsedLines,
        notes: invNotes.trim(),
      },
      { refreshSummary: true, successMessage: "Draft invoice created." },
    );
    if (res) {
      setInvTitle("");
      setInvNotes("");
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    const res = await exec(
      "record_payment",
      {
        invoiceId: payInvoiceId,
        amount: Math.round(Number(payAmount) || 0),
        method: payMethod,
        reference: payReference.trim(),
        receivedAt: payDate,
        notes: payNotes.trim(),
      },
      { refreshSummary: true, successMessage: "Payment recorded and reconciled." },
    );
    if (res) {
      setPayAmount("");
      setPayReference("");
      setPayNotes("");
    }
  }

  async function handleCreatePaymentLink(e: React.FormEvent) {
    e.preventDefault();
    if (!gwConfirm) {
      setLocalError(
        "Confirm the explicit gateway authorization box before creating a hosted payment link.",
      );
      return;
    }
    const res = (await exec(
      "create_payment_link",
      {
        invoiceId: gwInvoiceId,
        confirmGatewayCall: true,
        customerName: gwCustomerName.trim() || undefined,
        customerEmail: gwCustomerEmail.trim() || undefined,
        successUrl: gwSuccessUrl.trim() || undefined,
        cancelUrl: gwCancelUrl.trim() || undefined,
      },
      {
        refreshSummary: true,
        successMessage: "Hosted payment link created. Share manually with client.",
      },
    )) as { paymentLinkUrl?: string } | null;
    if (res?.paymentLinkUrl) {
      setGwConfirm(false);
    }
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    const payload =
      expCategory === "time"
        ? {
            title: expTitle.trim(),
            category: "time" as const,
            date: expDate,
            targetId: expTargetId || undefined,
            hours: Number(expHours) || 0,
            hourlyRate: Number(expHourlyRate) || 0,
            staffName: expStaffName.trim(),
            billable: expBillable,
            notes: expNotes.trim(),
          }
        : {
            title: expTitle.trim(),
            category: expCategory,
            date: expDate,
            targetId: expTargetId || undefined,
            amount: Math.round(Number(expAmount) || 0),
            vendor: expVendor.trim(),
            billable: expBillable,
            notes: expNotes.trim(),
          };
    const res = await exec("save_expense", payload, {
      refreshSummary: true,
      successMessage:
        expCategory === "time" ? "Time entry logged." : "Expense recorded.",
    });
    if (res) {
      setExpTitle("");
      setExpNotes("");
    }
  }

  async function handleSaveBillingConfig(
    e: React.FormEvent,
    extra: { clearStripeKey?: boolean; clearRazorpayKeys?: boolean } = {},
  ) {
    e.preventDefault();
    const res = (await exec(
      "save_billing_config",
      {
        provider: cfgProvider,
        mode: cfgMode,
        currency: cfgCurrency,
        taxRate: Math.max(0, Number(cfgTaxRate) || 0),
        paymentTermsDays: Math.max(0, Math.round(Number(cfgTermsDays) || 0)),
        usdToInrRate: Math.max(1, Number(cfgUsdInr) || 84),
        billingEntity: cfgEntity.trim() || "Marvoz Advisory",
        gstin: cfgGstin.trim(),
        bankDetails: cfgBankDetails.trim(),
        stripeSecretKey: cfgStripeKey.trim() || undefined,
        razorpayKeyId: cfgRzpId.trim() || undefined,
        razorpayKeySecret: cfgRzpSecret.trim() || undefined,
        clearStripeKey: extra.clearStripeKey,
        clearRazorpayKeys: extra.clearRazorpayKeys,
      },
      {
        refreshSummary: true,
        successMessage: "Billing & payment gateway settings saved.",
      },
    )) as { gatewayStatus?: GatewayStatus } | null;
    if (res) {
      setCfgStripeKey("");
      setCfgRzpId("");
      setCfgRzpSecret("");
    }
  }

  const tabs: { key: TabKey; label: string }[] = isAdmin
    ? [
        { key: "analytics", label: "Attribution & ROI" },
        { key: "reports", label: `Client Reports (${reports.length})` },
        {
          key: "billing_ops",
          label: `Retainers & Invoices (${invoices.length})`,
        },
        { key: "costs", label: `Costs & Time (${expenses.length})` },
        { key: "gateway", label: "Billing & Gateway" },
      ]
    : [
        { key: "analytics", label: "Attribution & Funnel" },
        { key: "reports", label: `Client Reports (${reports.length})` },
      ];

  return (
    <div className="min-w-0 space-y-4">
      {/* Navigation, Service Mode & Date Filter */}
      <section className="panel space-y-3">
        <div className="row items-center justify-between">
          <div className="row">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                className={tab === t.key ? "primary" : ""}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="row items-center text-xs">
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 font-medium">
              Service: {service.mode === "assisted" ? "Assisted" : "Managed"}{" "}
              (No Self-Service)
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => go("sales")}
            >
              Deals &amp; Pipeline →
            </button>
          </div>
        </div>

        <div className="row items-end justify-between border-t border-[var(--border)] pt-3">
          <div className="row items-end">
            <label>
              <span>From Date</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label>
              <span>To Date</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => refreshSummary(startDate, endDate)}
            >
              Apply Window
            </button>
            {(startDate || endDate) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  refreshSummary("", "");
                }}
              >
                All Time
              </button>
            )}
          </div>
          {!isAdmin && (
            <p className="muted text-xs m-0">
              Financial billing, retainers, costs, and payment controls are
              restricted to Admins. Client-safe attribution &amp; reports are
              active.
            </p>
          )}
        </div>

        {notice && (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 m-0">
            {notice}
          </p>
        )}
        {localError && (
          <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 m-0">
            {localError}
          </p>
        )}
      </section>

      {/* ================================================================= */}
      {/* TAB 1: ANALYTICS, ATTRIBUTION & (ADMIN-ONLY) PROFITABILITY / ROI  */}
      {/* ================================================================= */}
      {tab === "analytics" && (
        <>
          <section className="panel space-y-4">
            <div className="row items-center justify-between">
              <div>
                <h2>Sourced vs Influenced Attribution</h2>
                <p className="muted text-xs m-0">
                  Computed directly from live deals, meetings, proposals, and
                  targets in this client workspace.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => refreshSummary()}
              >
                Refresh Data
              </button>
            </div>

            {!analytics ? (
              <p className="muted text-sm">Loading live revenue analytics…</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="muted text-xs">Sourced Won Value</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">
                      {formatInr(analytics.attribution.sourced.wonValueInr)}
                    </div>
                    <div className="muted text-xs">
                      {analytics.attribution.sourced.wonCount} won ·{" "}
                      {analytics.attribution.sourcedShareOfWonPct}% of won
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="muted text-xs">Influenced Won Value</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">
                      {formatInr(analytics.attribution.influenced.wonValueInr)}
                    </div>
                    <div className="muted text-xs">
                      {analytics.attribution.influenced.wonCount} won ·{" "}
                      {analytics.attribution.influencedShareOfWonPct}% of won
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="muted text-xs">Active Pipeline (Weighted)</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">
                      {formatInr(analytics.attribution.total.openPipelineInr)}
                    </div>
                    <div className="muted text-xs">
                      Weighted:{" "}
                      {formatInr(
                        analytics.attribution.total.weightedPipelineInr,
                      )}{" "}
                      ({analytics.attribution.total.openCount} open)
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="muted text-xs">Overall Win Rate</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums">
                      {analytics.attribution.total.winRatePct}%
                    </div>
                    <div className="muted text-xs">
                      Avg deal:{" "}
                      {formatInr(analytics.attribution.total.avgDealSizeInr)}
                    </div>
                  </div>
                </div>

                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Attribution</th>
                      <th>Deals</th>
                      <th>Open</th>
                      <th>Open Pipeline</th>
                      <th>Weighted Pipeline</th>
                      <th>Won</th>
                      <th>Won Value</th>
                      <th>Win Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["Sourced", analytics.attribution.sourced],
                        ["Influenced", analytics.attribution.influenced],
                        ...(analytics.attribution.unattributed.dealCount > 0
                          ? [
                              [
                                "Unattributed",
                                analytics.attribution.unattributed,
                              ] as const,
                            ]
                          : []),
                        ["Total", analytics.attribution.total],
                      ] as const
                    ).map(([label, b]) => (
                      <tr
                        key={label}
                        className={label === "Total" ? "font-semibold" : ""}
                      >
                        <td>{label}</td>
                        <td className="tabular-nums">{b.dealCount}</td>
                        <td className="tabular-nums">{b.openCount}</td>
                        <td className="tabular-nums">
                          {formatInr(b.openPipelineInr)}
                        </td>
                        <td className="tabular-nums">
                          {formatInr(b.weightedPipelineInr)}
                        </td>
                        <td className="tabular-nums">{b.wonCount}</td>
                        <td className="tabular-nums">
                          {formatInr(b.wonValueInr)}
                        </td>
                        <td className="tabular-nums">{b.winRatePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {analytics && (
            <section className="panel space-y-4">
              <h2>Funnel Conversion &amp; Channel Breakdown</h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
                {[
                  ["Targets", analytics.funnel.targets, `${analytics.funnel.qualifiedTargets} qualified`],
                  ["Contacts", analytics.funnel.contacts, `${analytics.funnel.messagesSent} sent`],
                  ["Replies", analytics.funnel.repliesReceived, `${analytics.funnel.replyRatePct}% reply`],
                  ["Meetings", analytics.funnel.meetingsScheduled, `${analytics.funnel.meetingsHeld} held`],
                  ["Proposals", analytics.funnel.proposalsTotal, `${analytics.funnel.proposalsApproved} approved`],
                  ["Won Deals", analytics.funnel.dealsWon, `${analytics.funnel.dealsLost} lost`],
                ].map(([label, count, sub]) => (
                  <div
                    key={String(label)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3"
                  >
                    <div className="muted text-xs">{label}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">
                      {count}
                    </div>
                    <div className="muted text-xs">{sub}</div>
                  </div>
                ))}
              </div>
              <p className="muted text-xs m-0">
                Stage conversion: Target → Qualified{" "}
                <strong>{analytics.funnel.targetToQualifiedPct}%</strong> ·
                Qualified → Meeting{" "}
                <strong>{analytics.funnel.qualifiedToMeetingPct}%</strong> ·
                Meeting → Proposal{" "}
                <strong>{analytics.funnel.meetingToProposalPct}%</strong> ·
                Proposal → Won{" "}
                <strong>{analytics.funnel.proposalToWonPct}%</strong>
              </p>

              {analytics.channels.length > 0 ? (
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Source / Channel</th>
                      <th>Sourced</th>
                      <th>Influenced</th>
                      <th>Open Pipeline</th>
                      <th>Won Deals</th>
                      <th>Won Value</th>
                      <th>Win Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.channels.map((c) => (
                      <tr key={c.source}>
                        <td>{c.source}</td>
                        <td className="tabular-nums">{c.sourcedCount}</td>
                        <td className="tabular-nums">{c.influencedCount}</td>
                        <td className="tabular-nums">
                          {formatInr(c.openPipelineInr)}
                        </td>
                        <td className="tabular-nums">{c.wonCount}</td>
                        <td className="tabular-nums">
                          {formatInr(c.wonValueInr)}
                        </td>
                        <td className="tabular-nums">{c.winRatePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted text-sm">
                  No deals recorded yet in this window. Add deals in Sales to
                  populate channel attribution.
                </p>
              )}

              <details>
                <summary>
                  6-Month Velocity &amp; Loss Reasons (
                  {analytics.lossReasons.length} loss categories)
                </summary>
                <div className="mt-3 space-y-3">
                  <div className="gtm-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Month</th>
                        <th>Deals Created</th>
                        <th>Pipeline Created</th>
                        <th>Meetings Held</th>
                        <th>Deals Won</th>
                        <th>Sourced Won</th>
                        <th>Influenced Won</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.monthlyTrend.map((m) => (
                        <tr key={m.month}>
                          <td className="font-mono text-xs">{m.month}</td>
                          <td className="tabular-nums">{m.dealsCreated}</td>
                          <td className="tabular-nums">
                            {formatInr(m.pipelineCreatedInr)}
                          </td>
                          <td className="tabular-nums">{m.meetingsHeld}</td>
                          <td className="tabular-nums">{m.dealsWon}</td>
                          <td className="tabular-nums">
                            {formatInr(m.sourcedWonInr)}
                          </td>
                          <td className="tabular-nums">
                            {formatInr(m.influencedWonInr)}
                          </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {analytics.lossReasons.length > 0 && (
                    <div className="gtm-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Loss Reason</th>
                          <th>Lost Deals</th>
                          <th>Lost Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.lossReasons.map((lr) => (
                          <tr key={lr.reason}>
                            <td>{lr.reason}</td>
                            <td className="tabular-nums">{lr.count}</td>
                            <td className="tabular-nums">
                              {formatInr(lr.valueInr)}
                            </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </details>
            </section>
          )}

          {/* Admin-only Profitability & Funnel ROI */}
          {isAdmin && profitability && (
            <section className="panel space-y-4">
              <div className="row items-center justify-between">
                <div>
                  <h2>Admin Profitability &amp; Funnel ROI</h2>
                  <p className="muted text-xs m-0">
                    Admin-only view. Hidden from managers and clients. Combines
                    retainers, invoices, payments, expenses, staff hours, and
                    metered API/AI usage.
                  </p>
                </div>
                <div className="row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleExportLedger("profitability", "csv")}
                  >
                    Export Profitability CSV
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleExportLedger("profitability", "json")}
                  >
                    Export JSON
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="muted text-xs">Active Retainer MRR</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {formatInr(profitability.retainers.mrrInr)}
                  </div>
                  <div className="muted text-xs">
                    ARR {formatInr(profitability.retainers.arrInr)} ·{" "}
                    {profitability.retainers.activeCount} active (
                    {profitability.retainers.upcomingRenewals30d} renewing ≤30d)
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="muted text-xs">Invoiced / Collected</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {formatInr(profitability.billing.totalCollectedInr)}
                  </div>
                  <div className="muted text-xs">
                    Invoiced {formatInr(profitability.billing.totalInvoicedInr)}{" "}
                    · Due {formatInr(profitability.billing.outstandingInr)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="muted text-xs">Total Delivery Cost</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {formatInr(profitability.costs.totalTrackedCostInr)}
                  </div>
                  <div className="muted text-xs">
                    Exp {formatInr(profitability.costs.directExpensesInr)} ·
                    Time {formatInr(profitability.costs.laborCostInr)} (
                    {profitability.costs.loggedHours}h) · AI{" "}
                    {formatInr(profitability.costs.meteredUsageInr)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="muted text-xs">Net Profit &amp; Margin</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {formatInr(profitability.profitability.accrualProfitInr)}
                  </div>
                  <div className="muted text-xs">
                    Gross margin:{" "}
                    {profitability.profitability.grossMarginPct !== null
                      ? `${profitability.profitability.grossMarginPct}%`
                      : "—"}{" "}
                    · Eff. rate:{" "}
                    {profitability.profitability.effectiveHourlyRateInr !== null
                      ? `${formatInr(profitability.profitability.effectiveHourlyRateInr)}/h`
                      : "—"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                  <div className="muted text-xs">Client Won ROI</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {profitability.funnelRoi.wonRoiMultiple !== null
                      ? `${profitability.funnelRoi.wonRoiMultiple}x`
                      : "—"}
                  </div>
                  <div className="muted text-xs">
                    {profitability.funnelRoi.wonRoiPct !== null
                      ? `${profitability.funnelRoi.wonRoiPct}% net return`
                      : "Awaiting billed investment"}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                  <div className="muted text-xs">Sourced / Pipeline ROI</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {profitability.funnelRoi.sourcedRoiMultiple !== null
                      ? `${profitability.funnelRoi.sourcedRoiMultiple}x`
                      : "—"}{" "}
                    /{" "}
                    {profitability.funnelRoi.pipelineRoiMultiple !== null
                      ? `${profitability.funnelRoi.pipelineRoiMultiple}x`
                      : "—"}
                  </div>
                  <div className="muted text-xs">
                    Investment base{" "}
                    {formatInr(profitability.funnelRoi.clientInvestmentInr)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                  <div className="muted text-xs">Cost / Qualified &amp; Meeting</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {profitability.funnelRoi.costPerQualifiedInr !== null
                      ? formatInr(profitability.funnelRoi.costPerQualifiedInr)
                      : "—"}{" "}
                    /{" "}
                    {profitability.funnelRoi.costPerMeetingInr !== null
                      ? formatInr(profitability.funnelRoi.costPerMeetingInr)
                      : "—"}
                  </div>
                  <div className="muted text-xs">
                    Cost/Won:{" "}
                    {profitability.funnelRoi.costPerWonDealInr !== null
                      ? formatInr(profitability.funnelRoi.costPerWonDealInr)
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                  <div className="muted text-xs">Campaign Milestone Fees</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {profitability.billing.campaignEarnedInr !== null
                      ? formatInr(profitability.billing.campaignEarnedInr)
                      : "Unpriced"}
                  </div>
                  <div className="muted text-xs">
                    Advance {formatInr(profitability.billing.campaignAdvanceInr)}{" "}
                    · Paid{" "}
                    {profitability.billing.campaignPaidInr !== null
                      ? formatInr(profitability.billing.campaignPaidInr)
                      : "—"}
                  </div>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 2: CLIENT-SAFE WEEKLY / MONTHLY REPORTS, SCHEDULES & EXPORT   */}
      {/* ================================================================= */}
      {tab === "reports" && (
        <>
          <section className="panel space-y-3">
            <h2>Generate Client-Safe Executive Report</h2>
            <p className="muted text-xs m-0">
              Reports contain strictly client-safe attribution, funnel, and
              delivery metrics. Internal agency costs, margins, retainers, and
              billing details are never included.
            </p>
            <form onSubmit={handleGenerateReport} className="space-y-3">
              <div className="fields">
                <label>
                  <span>Cadence / Period</span>
                  <select
                    value={reportPeriod}
                    onChange={(e) =>
                      setReportPeriod(
                        e.target.value as "weekly" | "monthly" | "custom",
                      )
                    }
                  >
                    <option value="weekly">Weekly (last 7 days)</option>
                    <option value="monthly">Monthly (month-to-date)</option>
                    <option value="custom">Custom Window</option>
                  </select>
                </label>
                <label>
                  <span>Start Date (optional)</span>
                  <input
                    type="date"
                    value={reportStart}
                    onChange={(e) => setReportStart(e.target.value)}
                  />
                </label>
                <label>
                  <span>End Date (optional)</span>
                  <input
                    type="date"
                    value={reportEnd}
                    onChange={(e) => setReportEnd(e.target.value)}
                  />
                </label>
                <label>
                  <span>Custom Title (optional)</span>
                  <input
                    type="text"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder="Auto-generated if blank"
                  />
                </label>
              </div>
              <label>
                <span>Executive Summary Override (optional)</span>
                <textarea
                  rows={2}
                  value={reportSummaryText}
                  onChange={(e) => setReportSummaryText(e.target.value)}
                  placeholder="Leave blank for automatic client-safe narrative summary"
                />
              </label>
              <div className="fields">
                <label>
                  <span>Key Highlights (one per line)</span>
                  <textarea
                    rows={3}
                    value={reportHighlights}
                    onChange={(e) => setReportHighlights(e.target.value)}
                    placeholder="e.g. Closed enterprise pilot with ACME Corp"
                  />
                </label>
                <label>
                  <span>Next Steps (one per line)</span>
                  <textarea
                    rows={3}
                    value={reportNextSteps}
                    onChange={(e) => setReportNextSteps(e.target.value)}
                    placeholder="e.g. Review pending approval for Q1 sequence"
                  />
                </label>
              </div>
              <div className="row items-center justify-between">
                <label className="row items-center gap-2">
                  <input
                    type="checkbox"
                    checked={reportPublishNow}
                    onChange={(e) => setReportPublishNow(e.target.checked)}
                  />
                  <span>Publish immediately to client portal</span>
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  Generate Report
                </button>
              </div>
            </form>
          </section>

          <section className="panel space-y-3">
            <h2>Saved &amp; Published Reports ({reports.length})</h2>
            {reports.length === 0 ? (
              <p className="muted text-sm">
                No reports generated yet. Create a weekly or monthly report
                above.
              </p>
            ) : (
              <div className="space-y-3">
                {reports.map((rep) => {
                  const isEditing = editingReportId === rep.id;
                  return (
                    <div
                      key={rep.id}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2"
                    >
                      <div className="row items-center justify-between">
                        <div>
                          <strong>{rep.title}</strong>
                          <div className="muted text-xs">
                            {asStr(rep.data.period, "weekly").toUpperCase()} ·{" "}
                            {asStr(rep.data.startDate)} →{" "}
                            {asStr(rep.data.endDate, rep.due)} · Generated{" "}
                            {rep.createdAt.slice(0, 10)}
                          </div>
                        </div>
                        <div className="row items-center">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusPillClass(rep.status)}`}
                          >
                            {rep.status}
                          </span>
                          {rep.status !== "published" ? (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() =>
                                exec(
                                  "publish_report",
                                  { id: rep.id },
                                  {
                                    successMessage:
                                      "Report published to client portal.",
                                  },
                                )
                              }
                            >
                              Publish
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                exec(
                                  "unpublish_report",
                                  { id: rep.id },
                                  {
                                    successMessage:
                                      "Report moved back to draft.",
                                  },
                                )
                              }
                            >
                              Unpublish
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (isEditing) {
                                setEditingReportId(null);
                              } else {
                                setEditingReportId(rep.id);
                                setEditReportTitle(rep.title);
                                setEditReportText(asStr(rep.data.text));
                              }
                            }}
                          >
                            {isEditing ? "Cancel" : "Edit"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleExportReport(rep.id, "markdown")
                            }
                          >
                            .MD
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleExportReport(rep.id, "csv")}
                          >
                            .CSV
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleExportReport(rep.id, "json")}
                          >
                            .JSON
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              exec(
                                "delete_report",
                                { id: rep.id },
                                { successMessage: "Report deleted." },
                              )
                            }
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2 border-t border-[var(--border)] pt-2">
                          <label>
                            <span>Report Title</span>
                            <input
                              type="text"
                              value={editReportTitle}
                              onChange={(e) =>
                                setEditReportTitle(e.target.value)
                              }
                            />
                          </label>
                          <label>
                            <span>Client-Safe Markdown Content</span>
                            <textarea
                              rows={10}
                              value={editReportText}
                              onChange={(e) =>
                                setEditReportText(e.target.value)
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={async () => {
                              const ok = await exec(
                                "update_report",
                                {
                                  id: rep.id,
                                  title: editReportTitle,
                                  text: editReportText,
                                },
                                { successMessage: "Report updated." },
                              );
                              if (ok) setEditingReportId(null);
                            }}
                          >
                            Save Changes
                          </button>
                        </div>
                      ) : (
                        <details>
                          <summary>Preview Client-Safe Report Text</summary>
                          <pre className="mt-2 whitespace-pre-wrap rounded border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-xs leading-relaxed">
                            {asStr(rep.data.text)}
                          </pre>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel space-y-3">
            <h2>Scheduled Automated Report Generation</h2>
            <p className="muted text-xs m-0">
              Worker ticks generate scheduled weekly or monthly reports at zero
              AI/provider cost. Manager-created schedules always save drafts for
              review; only Admins may authorize automatic publishing.
            </p>
            <form onSubmit={handleSaveSchedule} className="space-y-3">
              <div className="fields">
                <label>
                  <span>Cadence</span>
                  <select
                    value={schedCadence}
                    onChange={(e) =>
                      setSchedCadence(e.target.value as "weekly" | "monthly")
                    }
                  >
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </label>
                {schedCadence === "weekly" ? (
                  <label>
                    <span>Day of Week (UTC)</span>
                    <select
                      value={schedDayOfWeek}
                      onChange={(e) =>
                        setSchedDayOfWeek(Number(e.target.value))
                      }
                    >
                      {WEEKDAYS.map((day, idx) => (
                        <option key={day} value={idx}>
                          {day}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    <span>Day of Month (1–28 UTC)</span>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={schedDayOfMonth}
                      onChange={(e) =>
                        setSchedDayOfMonth(Number(e.target.value) || 1)
                      }
                    />
                  </label>
                )}
                <label>
                  <span>Hour (UTC, 0–23)</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={schedHourUtc}
                    onChange={(e) =>
                      setSchedHourUtc(Number(e.target.value) || 0)
                    }
                  />
                </label>
              </div>
              <div className="row items-center justify-between">
                {isAdmin ? (
                  <label className="row items-center gap-2">
                    <input
                      type="checkbox"
                      checked={schedAutoPublish}
                      onChange={(e) => setSchedAutoPublish(e.target.checked)}
                    />
                    <span>
                      Auto-publish generated client-safe report to portal
                    </span>
                  </label>
                ) : (
                  <span className="muted text-xs">
                    Scheduled reports will be created as drafts for staff review.
                  </span>
                )}
                <button type="submit" className="primary" disabled={busy}>
                  Add Schedule
                </button>
              </div>
            </form>

            {schedules.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Schedule</th>
                    <th>Cadence</th>
                    <th>Next Run (UTC)</th>
                    <th>Delivery</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {schedules.map((s) => (
                    <tr key={s.id}>
                      <td>{s.title}</td>
                      <td>
                        {asStr(s.data.cadence) === "weekly"
                          ? `Weekly (${WEEKDAYS[asNum(s.data.dayOfWeek, 1)] ?? "Mon"} ${String(asNum(s.data.hourUtc, 9)).padStart(2, "0")}:00 UTC)`
                          : `Monthly (Day ${asNum(s.data.dayOfMonth, 1)} ${String(asNum(s.data.hourUtc, 9)).padStart(2, "0")}:00 UTC)`}
                      </td>
                      <td className="font-mono text-xs">
                        {asStr(s.data.nextRunAt).replace("T", " ").slice(0, 16)}
                      </td>
                      <td>
                        {asBool(s.data.autoPublish) &&
                        asBool(s.data.adminAuthorized)
                          ? "Auto-publish"
                          : "Draft for review"}
                      </td>
                      <td>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs ${statusPillClass(s.status)}`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            exec(
                              "delete_schedule",
                              { id: s.id },
                              { successMessage: "Schedule removed." },
                            )
                          }
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 3 (ADMIN ONLY): RETAINERS, INVOICES, PAYMENTS & RENEWALS      */}
      {/* ================================================================= */}
      {isAdmin && tab === "billing_ops" && (
        <>
          {/* Retainers & Renewals */}
          <section className="panel space-y-3">
            <div className="row items-center justify-between">
              <div>
                <h2>Admin-Managed Retainers &amp; Subscriptions</h2>
                <p className="muted text-xs m-0">
                  Strictly admin-managed for{" "}
                  <strong>{service.mode}</strong> services. No self-service
                  client checkout or automatic charging.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExportLedger("retainers", "csv")}
              >
                Export Retainers CSV
              </button>
            </div>

            <form onSubmit={handleSaveRetainer} className="space-y-3">
              <div className="fields">
                <label>
                  <span>Retainer Name</span>
                  <input
                    type="text"
                    required
                    value={retTitle}
                    onChange={(e) => setRetTitle(e.target.value)}
                    placeholder="e.g. Managed GTM Growth Retainer"
                  />
                </label>
                <label>
                  <span>Cadence</span>
                  <select
                    value={retCadence}
                    onChange={(e) =>
                      setRetCadence(
                        e.target.value as
                          | "monthly"
                          | "quarterly"
                          | "annual"
                          | "milestone",
                      )
                    }
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annual">Annual</option>
                    <option value="milestone">Milestone</option>
                  </select>
                </label>
                <label>
                  <span>Fee Amount</span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={retAmount}
                    onChange={(e) => setRetAmount(e.target.value)}
                  />
                </label>
                <label>
                  <span>Currency</span>
                  <select
                    value={retCurrency}
                    onChange={(e) =>
                      setRetCurrency(e.target.value as "INR" | "USD")
                    }
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </label>
                <label>
                  <span>Start Date</span>
                  <input
                    type="date"
                    required
                    value={retStartDate}
                    onChange={(e) => setRetStartDate(e.target.value)}
                  />
                </label>
                <label>
                  <span>Renewal Date</span>
                  <input
                    type="date"
                    required
                    value={retRenewalDate}
                    onChange={(e) => setRetRenewalDate(e.target.value)}
                  />
                </label>
                <label>
                  <span>Included Hours / Cycle</span>
                  <input
                    type="number"
                    min={0}
                    value={retIncludedHours}
                    onChange={(e) => setRetIncludedHours(e.target.value)}
                  />
                </label>
                <label>
                  <span>Scope Summary</span>
                  <input
                    type="text"
                    value={retScope}
                    onChange={(e) => setRetScope(e.target.value)}
                    placeholder="Deliverables & SLA scope"
                  />
                </label>
              </div>
              <div className="row items-center justify-between">
                <label className="row items-center gap-2">
                  <input
                    type="checkbox"
                    checked={retAutoDraft}
                    onChange={(e) => setRetAutoDraft(e.target.checked)}
                  />
                  <span>
                    Auto-create draft invoice on renewal cycle (never auto-charges)
                  </span>
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  Add Retainer
                </button>
              </div>
            </form>

            {retainers.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Retainer</th>
                    <th>Mode</th>
                    <th>Cadence</th>
                    <th>Amount</th>
                    <th>Renewal</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {retainers.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.title}</strong>
                        {asStr(r.data.scopeSummary) && (
                          <div className="muted text-xs">
                            {asStr(r.data.scopeSummary)}
                          </div>
                        )}
                      </td>
                      <td>{asStr(r.data.serviceMode, service.mode)}</td>
                      <td>{asStr(r.data.cadence)}</td>
                      <td className="tabular-nums">
                        {formatCurrency(
                          asNum(r.data.amount),
                          asStr(r.data.currency, "INR"),
                        )}
                      </td>
                      <td className="font-mono text-xs">
                        {asStr(r.data.renewalDate, r.due)}
                      </td>
                      <td>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs ${statusPillClass(r.status)}`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              exec(
                                "invoice_from_retainer",
                                { retainerId: r.id },
                                {
                                  refreshSummary: true,
                                  successMessage:
                                    "Draft invoice created from retainer.",
                                },
                              )
                            }
                          >
                            Draft Invoice
                          </button>
                          {r.status !== "cancelled" && (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() =>
                                exec(
                                  "renew_retainer",
                                  { id: r.id, createDraftInvoice: true },
                                  {
                                    refreshSummary: true,
                                    successMessage:
                                      "Retainer renewed and draft invoice created.",
                                  },
                                )
                              }
                            >
                              Renew
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              exec(
                                "delete_retainer",
                                { id: r.id },
                                {
                                  refreshSummary: true,
                                  successMessage: "Retainer deleted.",
                                },
                              )
                            }
                          >
                            Delete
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

          {/* Invoices */}
          <section className="panel space-y-3">
            <div className="row items-center justify-between">
              <h2>Invoices ({invoices.length})</h2>
              <div className="row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    exec(
                      "invoice_from_campaign",
                      {},
                      {
                        refreshSummary: true,
                        successMessage:
                          "Draft invoice created from earned campaign milestones.",
                      },
                    )
                  }
                >
                  Draft from Earned Milestones
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExportLedger("invoices", "csv")}
                >
                  Export Invoices CSV
                </button>
              </div>
            </div>

            <details>
              <summary>Create Custom Invoice</summary>
              <form onSubmit={handleSaveInvoice} className="mt-3 space-y-3">
                <div className="fields">
                  <label>
                    <span>Invoice Title</span>
                    <input
                      type="text"
                      required
                      value={invTitle}
                      onChange={(e) => setInvTitle(e.target.value)}
                      placeholder="e.g. December Managed GTM Retainer"
                    />
                  </label>
                  <label>
                    <span>Linked Retainer (optional)</span>
                    <select
                      value={invRetainerId}
                      onChange={(e) => setInvRetainerId(e.target.value)}
                    >
                      <option value="">None</option>
                      {retainers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Issue Date</span>
                    <input
                      type="date"
                      required
                      value={invIssueDate}
                      onChange={(e) => setInvIssueDate(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Due Date</span>
                    <input
                      type="date"
                      required
                      value={invDueDate}
                      onChange={(e) => setInvDueDate(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Tax / GST (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step="0.5"
                      value={invTaxRate}
                      onChange={(e) => setInvTaxRate(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Currency</span>
                    <select
                      value={invCurrency}
                      onChange={(e) =>
                        setInvCurrency(e.target.value as "INR" | "USD")
                      }
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-2">
                  <div className="row items-center justify-between">
                    <span className="text-xs font-medium">Line Items</span>
                    <button
                      type="button"
                      onClick={() =>
                        setInvLines((prev) => [
                          ...prev,
                          { description: "", quantity: "1", unitPrice: "0" },
                        ])
                      }
                    >
                      + Add Line
                    </button>
                  </div>
                  {invLines.map((line, idx) => (
                    <div key={idx} className="fields">
                      <label>
                        <span>Description</span>
                        <input
                          type="text"
                          value={line.description}
                          onChange={(e) =>
                            setInvLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, description: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        <span>Qty</span>
                        <input
                          type="number"
                          min={0.1}
                          step="0.5"
                          value={line.quantity}
                          onChange={(e) =>
                            setInvLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, quantity: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        <span>Unit Price</span>
                        <input
                          type="number"
                          min={0}
                          value={line.unitPrice}
                          onChange={(e) =>
                            setInvLines((prev) =>
                              prev.map((l, i) =>
                                i === idx
                                  ? { ...l, unitPrice: e.target.value }
                                  : l,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>
                  ))}
                </div>

                <label>
                  <span>Notes</span>
                  <input
                    type="text"
                    value={invNotes}
                    onChange={(e) => setInvNotes(e.target.value)}
                    placeholder="Payment instructions or milestone reference"
                  />
                </label>

                <button type="submit" className="primary" disabled={busy}>
                  Create Draft Invoice
                </button>
              </form>
            </details>

            {invoices.length === 0 ? (
              <p className="muted text-sm">
                No invoices yet. Draft from a retainer, earned campaign
                milestones, or custom line items above.
              </p>
            ) : (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Invoice</th>
                    <th>Due</th>
                    <th>Total</th>
                    <th>Paid / Balance</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
                    const curr = asStr(inv.data.currency, "INR");
                    const total = asNum(inv.data.amount);
                    const paid = asNum(inv.data.paidAmount);
                    const balance = Math.max(0, total - paid);
                    const linkUrl = asStr(inv.data.paymentLinkUrl);
                    return (
                      <tr key={inv.id}>
                        <td>
                          <strong>
                            {asStr(inv.data.invoiceNumber, inv.id)}
                          </strong>
                          <div className="muted text-xs">{inv.title}</div>
                          {linkUrl && (
                            <a
                              href={linkUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs underline"
                            >
                              Hosted Payment Link ↗
                            </a>
                          )}
                        </td>
                        <td className="font-mono text-xs">{inv.due || "—"}</td>
                        <td className="tabular-nums">
                          {formatCurrency(total, curr)}
                        </td>
                        <td className="tabular-nums text-xs">
                          Paid: {formatCurrency(paid, curr)}
                          <br />
                          Due: {formatCurrency(balance, curr)}
                        </td>
                        <td>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs ${statusPillClass(inv.status)}`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            {inv.status === "draft" && (
                              <>
                                <button
                                  type="button"
                                  className="primary"
                                  disabled={busy}
                                  onClick={() =>
                                    exec(
                                      "transition_invoice",
                                      { id: inv.id, transition: "issue" },
                                      {
                                        refreshSummary: true,
                                        successMessage: "Invoice issued.",
                                      },
                                    )
                                  }
                                >
                                  Issue
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    exec(
                                      "delete_invoice",
                                      { id: inv.id },
                                      {
                                        refreshSummary: true,
                                        successMessage: "Draft invoice deleted.",
                                      },
                                    )
                                  }
                                >
                                  Delete
                                </button>
                              </>
                            )}
                            {inv.status === "overdue" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  exec(
                                    "transition_invoice",
                                    { id: inv.id, transition: "reopen" },
                                    {
                                      refreshSummary: true,
                                      successMessage:
                                        "Due date extended by 7 days.",
                                    },
                                  )
                                }
                              >
                                Extend +7d
                              </button>
                            )}
                            {inv.status !== "void" &&
                              inv.status !== "paid" &&
                              paid === 0 && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    exec(
                                      "transition_invoice",
                                      { id: inv.id, transition: "void" },
                                      {
                                        refreshSummary: true,
                                        successMessage: "Invoice voided.",
                                      },
                                    )
                                  }
                                >
                                  Void
                                </button>
                              )}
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

          {/* Payments & Optional Hosted Gateway Link */}
          <section className="panel space-y-4">
            <div className="row items-center justify-between">
              <h2>Payments &amp; Hosted Payment Links ({payments.length})</h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExportLedger("payments", "csv")}
              >
                Export Payments CSV
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-3">
              <h3>Record Verified Manual / Bank / Gateway Payment</h3>
              <div className="fields">
                <label>
                  <span>Open Invoice</span>
                  <select
                    required
                    value={payInvoiceId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPayInvoiceId(id);
                      const inv = openInvoices.find((i) => i.id === id);
                      if (inv) {
                        const rem = Math.max(
                          0,
                          asNum(inv.data.amount) - asNum(inv.data.paidAmount),
                        );
                        setPayAmount(String(rem));
                      }
                    }}
                  >
                    <option value="">Select open invoice…</option>
                    {openInvoices.map((inv) => {
                      const rem = Math.max(
                        0,
                        asNum(inv.data.amount) - asNum(inv.data.paidAmount),
                      );
                      return (
                        <option key={inv.id} value={inv.id}>
                          {asStr(inv.data.invoiceNumber, inv.id)} (Due:{" "}
                          {formatCurrency(rem, asStr(inv.data.currency, "INR"))}
                          )
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label>
                  <span>Amount Received</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </label>
                <label>
                  <span>Method</span>
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as
                          | "bank_transfer"
                          | "upi"
                          | "wire"
                          | "cheque"
                          | "stripe"
                          | "razorpay"
                          | "other",
                      )
                    }
                  >
                    <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                    <option value="upi">UPI</option>
                    <option value="wire">International Wire</option>
                    <option value="cheque">Cheque</option>
                    <option value="stripe">Stripe Settlement</option>
                    <option value="razorpay">Razorpay Settlement</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  <span>UTR / Transaction Reference</span>
                  <input
                    type="text"
                    required
                    value={payReference}
                    onChange={(e) => setPayReference(e.target.value)}
                    placeholder="e.g. UTR20261218001"
                  />
                </label>
                <label>
                  <span>Received Date</span>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                  />
                </label>
                <label>
                  <span>Notes</span>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="primary"
                disabled={busy || openInvoices.length === 0}
              >
                Record Payment
              </button>
            </form>

            {gatewayStatus && gatewayStatus.provider !== "none" && (
              <details>
                <summary>
                  Generate Optional Hosted Payment Link (
                  {gatewayStatus.provider.toUpperCase()} ·{" "}
                  {gatewayStatus.configured ? "Ready" : "Keys Missing"})
                </summary>
                <form
                  onSubmit={handleCreatePaymentLink}
                  className="mt-3 space-y-3"
                >
                  <p className="muted text-xs m-0">
                    Generates a hosted {gatewayStatus.provider} checkout link
                    for an issued invoice. Never stores cards or performs
                    automatic/background charges.
                  </p>
                  <div className="fields">
                    <label>
                      <span>Open Invoice</span>
                      <select
                        required
                        value={gwInvoiceId}
                        onChange={(e) => setGwInvoiceId(e.target.value)}
                      >
                        <option value="">Select open invoice…</option>
                        {openInvoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {asStr(inv.data.invoiceNumber, inv.id)} —{" "}
                            {formatCurrency(
                              Math.max(
                                0,
                                asNum(inv.data.amount) -
                                  asNum(inv.data.paidAmount),
                              ),
                              asStr(inv.data.currency, "INR"),
                            )}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Client Contact Name (optional)</span>
                      <input
                        type="text"
                        value={gwCustomerName}
                        onChange={(e) => setGwCustomerName(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Client Billing Email (optional)</span>
                      <input
                        type="email"
                        value={gwCustomerEmail}
                        onChange={(e) => setGwCustomerEmail(e.target.value)}
                      />
                    </label>
                    {gatewayStatus.provider === "stripe" && (
                      <>
                        <label>
                          <span>HTTPS Success Redirect URL</span>
                          <input
                            type="url"
                            value={gwSuccessUrl}
                            onChange={(e) => setGwSuccessUrl(e.target.value)}
                            placeholder="https://your-domain.com/?payment=success"
                          />
                        </label>
                        <label>
                          <span>HTTPS Cancel Redirect URL</span>
                          <input
                            type="url"
                            value={gwCancelUrl}
                            onChange={(e) => setGwCancelUrl(e.target.value)}
                            placeholder="https://your-domain.com/?payment=cancelled"
                          />
                        </label>
                      </>
                    )}
                  </div>
                  <div className="row items-center justify-between">
                    <label className="row items-center gap-2">
                      <input
                        type="checkbox"
                        checked={gwConfirm}
                        onChange={(e) => setGwConfirm(e.target.checked)}
                      />
                      <span>
                        Confirm explicit live {gatewayStatus.provider} API call
                        (creates hosted link only, no auto-charge)
                      </span>
                    </label>
                    <button
                      type="submit"
                      className="primary"
                      disabled={
                        busy ||
                        !gatewayStatus.configured ||
                        !gwConfirm ||
                        !gwInvoiceId
                      }
                    >
                      Create Payment Link
                    </button>
                  </div>
                </form>
              </details>
            )}

            {payments.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Method &amp; Ref</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => {
                    const isGatewayPending =
                      p.status === "pending" && Boolean(asStr(p.data.gatewayId));
                    const link = asStr(p.data.paymentLinkUrl);
                    return (
                      <tr key={p.id}>
                        <td>{asStr(p.data.invoiceNumber, p.title)}</td>
                        <td className="font-mono text-xs">
                          {asStr(p.data.receivedAt, p.due) || "—"}
                        </td>
                        <td className="tabular-nums">
                          {formatCurrency(
                            asNum(p.data.amount),
                            asStr(p.data.currency, "INR"),
                          )}
                        </td>
                        <td className="text-xs">
                          {asStr(p.data.method)} · {asStr(p.data.reference)}
                          {link && (
                            <div>
                              <a
                                href={link}
                                target="_blank"
                                rel="noreferrer"
                                className="underline"
                              >
                                Open Hosted Link ↗
                              </a>
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs ${statusPillClass(p.status)}`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            {isGatewayPending && (
                              <button
                                type="button"
                                className="primary"
                                disabled={busy}
                                onClick={() =>
                                  exec(
                                    "verify_payment_link",
                                    { paymentId: p.id },
                                    {
                                      refreshSummary: true,
                                      successMessage:
                                        "Gateway payment status synced.",
                                    },
                                  )
                                }
                              >
                                Verify Status
                              </button>
                            )}
                            {p.status === "completed" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  exec(
                                    "refund_payment",
                                    {
                                      id: p.id,
                                      reason: "Marked refunded by admin",
                                    },
                                    {
                                      refreshSummary: true,
                                      successMessage:
                                        "Payment marked refunded & invoice recalculated.",
                                    },
                                  )
                                }
                              >
                                Mark Refunded
                              </button>
                            )}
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
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 4 (ADMIN ONLY): EXPENSES, TIME TRACKING & METERED AI USAGE    */}
      {/* ================================================================= */}
      {isAdmin && tab === "costs" && (
        <>
          <section className="panel space-y-3">
            <div className="row items-center justify-between">
              <div>
                <h2>Log Delivery Costs &amp; Staff Time</h2>
                <p className="muted text-xs m-0">
                  Admin-only cost ledger feeding client profitability and unit
                  economics.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExportLedger("expenses", "csv")}
              >
                Export Expenses CSV
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-3">
              <div className="fields">
                <label>
                  <span>Entry Type / Category</span>
                  <select
                    value={expCategory}
                    onChange={(e) =>
                      setExpCategory(
                        e.target.value as
                          | "time"
                          | "vendor"
                          | "media"
                          | "tool"
                          | "contractor"
                          | "other",
                      )
                    }
                  >
                    <option value="time">Staff Time / Labor</option>
                    <option value="vendor">Data / Research Vendor</option>
                    <option value="media">Paid Media / Ads</option>
                    <option value="tool">Software / Tooling</option>
                    <option value="contractor">External Contractor</option>
                    <option value="other">Other Expense</option>
                  </select>
                </label>
                <label>
                  <span>Description</span>
                  <input
                    type="text"
                    required
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    placeholder={
                      expCategory === "time"
                        ? "e.g. Account strategy & sequence review"
                        : "e.g. LinkedIn Sales Navigator seat"
                    }
                  />
                </label>
                <label>
                  <span>Date</span>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                  />
                </label>
                {expCategory === "time" ? (
                  <>
                    <label>
                      <span>Hours</span>
                      <input
                        type="number"
                        min={0.25}
                        max={500}
                        step="0.25"
                        required
                        value={expHours}
                        onChange={(e) => setExpHours(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Internal Hourly Rate (₹)</span>
                      <input
                        type="number"
                        min={0}
                        required
                        value={expHourlyRate}
                        onChange={(e) => setExpHourlyRate(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Staff Member</span>
                      <input
                        type="text"
                        value={expStaffName}
                        onChange={(e) => setExpStaffName(e.target.value)}
                        placeholder="e.g. Priya S."
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      <span>Amount (₹)</span>
                      <input
                        type="number"
                        min={0}
                        required
                        value={expAmount}
                        onChange={(e) => setExpAmount(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Vendor</span>
                      <input
                        type="text"
                        value={expVendor}
                        onChange={(e) => setExpVendor(e.target.value)}
                        placeholder="Vendor name"
                      />
                    </label>
                  </>
                )}
                <label>
                  <span>Related Target Account (optional)</span>
                  <select
                    value={expTargetId}
                    onChange={(e) => setExpTargetId(e.target.value)}
                  >
                    <option value="">General client delivery</option>
                    {campaign.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.company}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Notes</span>
                  <input
                    type="text"
                    value={expNotes}
                    onChange={(e) => setExpNotes(e.target.value)}
                  />
                </label>
              </div>
              <div className="row items-center justify-between">
                <label className="row items-center gap-2">
                  <input
                    type="checkbox"
                    checked={expBillable}
                    onChange={(e) => setExpBillable(e.target.checked)}
                  />
                  <span>Billable delivery work / pass-through expense</span>
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  {expCategory === "time" ? "Log Time" : "Record Expense"}
                </button>
              </div>
            </form>

            {expenses.length > 0 && (
              <div className="gtm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                    <th>Description</th>
                    <th>Staff / Vendor</th>
                    <th>Hours</th>
                    <th>Cost (₹)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((exp) => {
                    const isTime = asStr(exp.data.category) === "time";
                    return (
                      <tr key={exp.id}>
                        <td className="font-mono text-xs">
                          {asStr(exp.data.date, exp.due)}
                        </td>
                        <td>{asStr(exp.data.category)}</td>
                        <td>{exp.title}</td>
                        <td>
                          {isTime
                            ? asStr(exp.data.staffName, "Team")
                            : asStr(exp.data.vendor, "—")}
                        </td>
                        <td className="tabular-nums">
                          {isTime ? `${asNum(exp.data.hours)}h` : "—"}
                        </td>
                        <td className="tabular-nums">
                          {formatInr(asNum(exp.data.amount))}
                        </td>
                        <td>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              exec(
                                "delete_expense",
                                { id: exp.id },
                                {
                                  refreshSummary: true,
                                  successMessage: "Entry deleted.",
                                },
                              )
                            }
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel space-y-3">
            <h2>Metered AI &amp; Research Provider Usage</h2>
            <p className="muted text-xs m-0">
              Live read-only metering from SQLite <code>usage_log</code> for{" "}
              <code>gtm:{campaign.id}:*</code>.
            </p>
            {!usageSummary || usageSummary.byProvider.length === 0 ? (
              <p className="muted text-sm">
                No metered provider calls logged for this client in the selected
                window.
              </p>
            ) : (
              <>
                <div className="muted text-xs">
                  Total calls: <strong>{usageSummary.totalCalls}</strong> ·
                  Tokens:{" "}
                  <strong>{usageSummary.totalTokens.toLocaleString()}</strong> ·
                  Est. cost:{" "}
                  <strong>
                    ${usageSummary.totalCostUsd.toFixed(4)} (
                    {formatInr(usageSummary.totalCostInr)} @ ₹
                    {usageSummary.usdToInrRate}/USD)
                  </strong>
                </div>
                <div className="gtm-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Provider</th>
                        <th>Status</th>
                      <th>Calls</th>
                      <th>Tokens</th>
                      <th>Cost (USD)</th>
                      <th>Cost (INR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageSummary.byProvider.map((u, i) => (
                      <tr key={`${u.provider}-${u.status}-${i}`}>
                        <td>{u.provider}</td>
                        <td>{u.status}</td>
                        <td className="tabular-nums">{u.calls}</td>
                        <td className="tabular-nums">
                          {u.tokens.toLocaleString()}
                        </td>
                        <td className="tabular-nums">
                          ${u.costUsd.toFixed(4)}
                        </td>
                        <td className="tabular-nums">
                          {formatInr(u.costInr)}
                        </td>
                      </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* TAB 5 (ADMIN ONLY): BILLING DEFAULTS & OPTIONAL PAYMENT GATEWAY   */}
      {/* ================================================================= */}
      {isAdmin && tab === "gateway" && (
        <section className="panel space-y-4">
          <div>
            <h2>Billing Defaults &amp; Optional Payment Gateway</h2>
            <p className="muted text-xs m-0">
              API secrets are stored encrypted (AES-256-GCM) in a dedicated
              per-client vault or loaded from per-client environment variables —
              never stored in GTM items or exposed to clients/managers.
              Automatic charging is permanently disabled; links are created only
              when an admin explicitly confirms.
            </p>
          </div>

          {gatewayStatus && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-xs space-y-1">
              <div>
                <strong>Active Gateway:</strong>{" "}
                {gatewayStatus.provider.toUpperCase()} ({gatewayStatus.mode}) ·{" "}
                <strong>Credentials:</strong>{" "}
                {gatewayStatus.provider === "none"
                  ? "Manual bank/UPI invoicing"
                  : gatewayStatus.configured
                    ? "Configured"
                    : "Not configured"}
              </div>
              <div>
                Stripe key source: <code>{gatewayStatus.stripe.source}</code> ·
                Razorpay ID source:{" "}
                <code>{gatewayStatus.razorpay.keyIdSource}</code> · Secret
                source: <code>{gatewayStatus.razorpay.keySecretSource}</code>
              </div>
              <div className="muted">
                Per-client env var suffix (UTF-8 hex):{" "}
                <code>STRIPE_SECRET_KEY_{gatewayStatus.envSuffix}</code>,{" "}
                <code>RAZORPAY_KEY_ID_{gatewayStatus.envSuffix}</code>,{" "}
                <code>RAZORPAY_KEY_SECRET_{gatewayStatus.envSuffix}</code>
              </div>
            </div>
          )}

          <form onSubmit={(e) => handleSaveBillingConfig(e)} className="space-y-4">
            <div className="fields">
              <label>
                <span>Billing Legal Entity</span>
                <input
                  type="text"
                  required
                  value={cfgEntity}
                  onChange={(e) => setCfgEntity(e.target.value)}
                />
              </label>
              <label>
                <span>GSTIN / Tax ID (optional)</span>
                <input
                  type="text"
                  value={cfgGstin}
                  onChange={(e) => setCfgGstin(e.target.value)}
                />
              </label>
              <label>
                <span>Default Currency</span>
                <select
                  value={cfgCurrency}
                  onChange={(e) =>
                    setCfgCurrency(e.target.value as "INR" | "USD")
                  }
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </label>
              <label>
                <span>Default Tax / GST (%)</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={cfgTaxRate}
                  onChange={(e) => setCfgTaxRate(e.target.value)}
                />
              </label>
              <label>
                <span>Default Payment Terms (days)</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={cfgTermsDays}
                  onChange={(e) => setCfgTermsDays(e.target.value)}
                />
              </label>
              <label>
                <span>USD → INR Conversion Rate (for AI usage)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  step="0.5"
                  value={cfgUsdInr}
                  onChange={(e) => setCfgUsdInr(e.target.value)}
                />
              </label>
            </div>

            <label>
              <span>Bank / Wire / UPI Transfer Instructions (Non-Secret)</span>
              <textarea
                rows={2}
                value={cfgBankDetails}
                onChange={(e) => setCfgBankDetails(e.target.value)}
                placeholder="Account name, IFSC/SWIFT, UPI ID for issued invoices"
              />
            </label>

            <div className="fields border-t border-[var(--border)] pt-3">
              <label>
                <span>Optional Payment Gateway</span>
                <select
                  value={cfgProvider}
                  onChange={(e) =>
                    setCfgProvider(
                      e.target.value as "none" | "stripe" | "razorpay",
                    )
                  }
                >
                  <option value="none">None (Manual Invoicing Only)</option>
                  <option value="stripe">Stripe (Hosted Checkout Links)</option>
                  <option value="razorpay">
                    Razorpay (Hosted Payment Links)
                  </option>
                </select>
              </label>
              <label>
                <span>Gateway Mode</span>
                <select
                  value={cfgMode}
                  onChange={(e) =>
                    setCfgMode(e.target.value as "test" | "live")
                  }
                >
                  <option value="test">Test / Sandbox</option>
                  <option value="live">Live</option>
                </select>
              </label>
              {cfgProvider === "stripe" && (
                <label>
                  <span>Stripe Secret Key (write-only encrypted vault)</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={cfgStripeKey}
                    onChange={(e) => setCfgStripeKey(e.target.value)}
                    placeholder="sk_test_... or sk_live_... (leave blank to keep existing)"
                  />
                </label>
              )}
              {cfgProvider === "razorpay" && (
                <>
                  <label>
                    <span>Razorpay Key ID (write-only encrypted vault)</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={cfgRzpId}
                      onChange={(e) => setCfgRzpId(e.target.value)}
                      placeholder="rzp_test_... or rzp_live_..."
                    />
                  </label>
                  <label>
                    <span>Razorpay Key Secret (write-only encrypted vault)</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={cfgRzpSecret}
                      onChange={(e) => setCfgRzpSecret(e.target.value)}
                      placeholder="Leave blank to keep existing"
                    />
                  </label>
                </>
              )}
            </div>

            <div className="row items-center justify-between">
              <div className="row">
                {cfgProvider === "stripe" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) =>
                      handleSaveBillingConfig(e, { clearStripeKey: true })
                    }
                  >
                    Disable / Clear Stripe Key
                  </button>
                )}
                {cfgProvider === "razorpay" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) =>
                      handleSaveBillingConfig(e, { clearRazorpayKeys: true })
                    }
                  >
                    Disable / Clear Razorpay Keys
                  </button>
                )}
              </div>
              <button type="submit" className="primary" disabled={busy}>
                Save Billing Settings
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
