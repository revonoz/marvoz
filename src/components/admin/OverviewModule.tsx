"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FileCheck2,
  Handshake,
  Inbox,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { OverviewPayload } from "@/app/api/admin/overview/route";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";

function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function shortDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

export function OverviewModule() {
  const { role, basePath, managerLabel, expireSession } = useAdminSession();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const res = await adminFetch("/api/admin/overview");
        const body = (await res.json()) as OverviewPayload & { error?: string };
        if (!res.ok) {
          throw new Error(body.error || "Could not load today's overview.");
        }
        setData(body);
      } catch (e) {
        if (e instanceof AdminUnauthorizedError) {
          expireSession();
        } else {
          setError(
            e instanceof Error ? e.message : "Could not load today's overview.",
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [expireSession],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const gtmBase = `${basePath}/gtm`;
  const attention = data?.attention;
  const totalAttentionCount =
    (attention?.pendingApprovalsTotal ?? 0) +
    (attention?.overdueTasksTotal ?? 0) +
    (attention?.stalledDealsTotal ?? 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#DCD9CF] bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[#181C1B] sm:text-2xl">
              Today Overview
            </h1>
            {managerLabel && (
              <span className="rounded-full border border-[#6E9B87]/40 bg-[#6E9B87]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#143D32]">
                {managerLabel}
              </span>
            )}
          </div>
          <p className="text-sm text-[#555E5B]">
            Your calm daily view of client approvals, open tasks, stalled deals,
            and active workspaces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void load(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3.5 py-2 text-xs font-semibold text-[#181C1B] transition-colors hover:border-[#6E9B87] hover:bg-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
          <Link
            href={`${basePath}/onboarding`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#143D32] px-4 py-2 text-xs font-semibold text-white no-underline transition-colors hover:bg-[#0F2E26]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Onboard Client</span>
          </Link>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((slot) => (
            <div
              key={slot}
              className="h-28 animate-pulse rounded-2xl border border-[#DCD9CF] bg-white p-5"
            />
          ))}
        </div>
      ) : (
        data && (
          <>
            {/* 4 Clean Summary Metric Cards */}
            <section
              aria-label="Daily summary"
              className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Link
                href={
                  data.clients[0]
                    ? `${gtmBase}?section=delivery&clientId=${encodeURIComponent(data.clients[0].id)}`
                    : `${gtmBase}?section=delivery`
                }
                className="group rounded-2xl border border-[#DCD9CF] bg-white p-5 no-underline transition-colors hover:border-[#6E9B87]"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#555E5B]">
                  <span>Pending Approvals</span>
                  <FileCheck2 className="h-4 w-4 text-[#143D32]" />
                </div>
                <div className="mt-2.5 text-2xl font-bold tracking-tight text-[#181C1B]">
                  {data.attention.pendingApprovalsTotal}
                </div>
                <p className="mt-1 text-xs text-[#555E5B] group-hover:text-[#143D32]">
                  {data.attention.pendingApprovalsTotal > 0
                    ? "Waiting on sign-off →"
                    : "Nothing waiting →"}
                </p>
              </Link>

              <Link
                href={
                  data.clients[0]
                    ? `${gtmBase}?section=delivery&clientId=${encodeURIComponent(data.clients[0].id)}`
                    : `${gtmBase}?section=delivery`
                }
                className="group rounded-2xl border border-[#DCD9CF] bg-white p-5 no-underline transition-colors hover:border-[#6E9B87]"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#555E5B]">
                  <span>Open Tasks & Follow-ups</span>
                  <Clock className="h-4 w-4 text-[#143D32]" />
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold tracking-tight text-[#181C1B]">
                    {data.attention.dueTasksTotal}
                  </span>
                  {data.attention.overdueTasksTotal > 0 && (
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      {data.attention.overdueTasksTotal} overdue
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#555E5B] group-hover:text-[#143D32]">
                  View tasks & delivery →
                </p>
              </Link>

              <Link
                href={`${basePath}/campaigns`}
                className="group rounded-2xl border border-[#DCD9CF] bg-white p-5 no-underline transition-colors hover:border-[#6E9B87]"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#555E5B]">
                  <span>Active Clients</span>
                  <Building2 className="h-4 w-4 text-[#143D32]" />
                </div>
                <div className="mt-2.5 text-2xl font-bold tracking-tight text-[#181C1B]">
                  {data.clients.length}
                </div>
                <p className="mt-1 text-xs text-[#555E5B] group-hover:text-[#143D32]">
                  Manage campaigns →
                </p>
              </Link>

              <Link
                href={`${basePath}/enquiries`}
                className="group rounded-2xl border border-[#DCD9CF] bg-white p-5 no-underline transition-colors hover:border-[#6E9B87]"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#555E5B]">
                  <span>Inbound Enquiries</span>
                  <Inbox className="h-4 w-4 text-[#143D32]" />
                </div>
                <div className="mt-2.5 text-2xl font-bold tracking-tight text-[#181C1B]">
                  {data.attention.enquiriesTotal}
                </div>
                <p className="mt-1 text-xs text-[#555E5B] group-hover:text-[#143D32]">
                  Review enquiries →
                </p>
              </Link>
            </section>

            {/* Needs Attention Today + Recent Enquiries */}
            <div className="grid gap-5 lg:grid-cols-3">
              <section
                aria-label="Needs attention today"
                className="rounded-2xl border border-[#DCD9CF] bg-white p-5 lg:col-span-2"
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#ECEAE3] pb-3.5">
                  <div>
                    <h2 className="text-base font-bold text-[#181C1B]">
                      Needs Attention Today
                    </h2>
                    <p className="text-xs text-[#555E5B]">
                      Approvals, due follow-ups, and deals that need a next
                      step.
                    </p>
                  </div>
                  {totalAttentionCount > 0 && (
                    <span className="rounded-lg bg-[#143D32]/10 px-2.5 py-1 text-xs font-semibold text-[#143D32]">
                      {totalAttentionCount} priority items
                    </span>
                  )}
                </div>

                {data.attention.pendingApprovals.length === 0 &&
                data.attention.dueTasks.length === 0 &&
                data.attention.stalledDeals.length === 0 ? (
                  <div className="flex flex-col items-start gap-3 py-8 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#143D32]" />
                      <div>
                        <p className="text-sm font-semibold text-[#181C1B]">
                          You&apos;re all caught up
                        </p>
                        <p className="text-xs text-[#555E5B]">
                          No overdue tasks, pending client approvals, or stalled
                          deals right now.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`${basePath}/onboarding`}
                        className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#181C1B] no-underline hover:border-[#6E9B87] hover:bg-white"
                      >
                        Add a Client
                      </Link>
                      {data.hasLabAccess && (
                        <Link
                          href={`${gtmBase}?section=acquisition`}
                          className="rounded-xl bg-[#143D32] px-3 py-1.5 text-xs font-semibold text-white no-underline hover:bg-[#0F2E26]"
                        >
                          Find Agency Leads
                        </Link>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[#ECEAE3] pt-2">
                    {data.attention.pendingApprovals.map((item) => (
                      <div
                        key={`apr-${item.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              Approval
                            </span>
                            <span className="text-xs font-semibold text-[#143D32]">
                              {item.clientName}
                            </span>
                            {item.due && (
                              <span className="text-[11px] text-[#555E5B]">
                                Due {shortDate(item.due)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-sm font-medium text-[#181C1B]">
                            {item.title}
                          </p>
                        </div>
                        <Link
                          href={`${gtmBase}?section=delivery&clientId=${encodeURIComponent(item.clientId)}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                        >
                          <span>Review</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ))}

                    {data.attention.dueTasks.map((task) => (
                      <div
                        key={`tsk-${task.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                task.overdue
                                  ? "bg-red-50 text-red-700"
                                  : "bg-[#F5F4F0] text-[#143D32]"
                              }`}
                            >
                              {task.overdue ? "Overdue Task" : "Task"}
                            </span>
                            <span className="text-xs font-semibold text-[#143D32]">
                              {task.clientName}
                            </span>
                            {task.due && (
                              <span className="text-[11px] text-[#555E5B]">
                                Due {shortDate(task.due)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-sm font-medium text-[#181C1B]">
                            {task.title}
                          </p>
                        </div>
                        <Link
                          href={`${gtmBase}?section=delivery&clientId=${encodeURIComponent(task.clientId)}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ))}

                    {data.attention.stalledDeals.map((deal) => (
                      <div
                        key={`deal-${deal.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                              Stalled Deal
                            </span>
                            <span className="text-xs font-semibold text-[#143D32]">
                              {deal.clientName}
                            </span>
                            <span className="text-[11px] text-[#555E5B]">
                              {deal.reason}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-sm font-medium text-[#181C1B]">
                            {deal.title}
                          </p>
                        </div>
                        <Link
                          href={`${gtmBase}?section=rescue&clientId=${encodeURIComponent(deal.clientId)}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                        >
                          <span>Open Deal</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Right Column: Agency Snapshot & Recent Enquiries */}
              <div className="space-y-5">
                {data.agency && (
                  <section
                    aria-label="Our Agency snapshot"
                    className="rounded-2xl border border-[#DCD9CF] bg-white p-5"
                  >
                    <div className="flex items-center justify-between border-b border-[#ECEAE3] pb-3">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-[#143D32]" />
                        <h2 className="text-base font-bold text-[#181C1B]">
                          Our Agency
                        </h2>
                      </div>
                      <Link
                        href={
                          role === "admin"
                            ? `${gtmBase}?section=founder`
                            : `${gtmBase}?section=acquisition`
                        }
                        className="text-xs font-semibold text-[#143D32] hover:underline"
                      >
                        Open →
                      </Link>
                    </div>

                    <dl className="mt-3.5 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <dt className="text-xs text-[#555E5B]">
                          Qualified Agency Leads
                        </dt>
                        <dd className="font-semibold text-[#181C1B]">
                          {data.agency.qualifiedLeadsCount}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-xs text-[#555E5B]">
                          Growth Audits
                        </dt>
                        <dd className="font-semibold text-[#181C1B]">
                          {data.agency.auditsCount}
                          {data.agency.pendingAuditsCount > 0 && (
                            <span className="ml-1.5 text-[11px] font-normal text-[#555E5B]">
                              ({data.agency.pendingAuditsCount} in draft)
                            </span>
                          )}
                        </dd>
                      </div>
                      {role === "admin" &&
                        data.agency.monthlyRetainerInr !== null && (
                          <div className="flex items-center justify-between border-t border-[#ECEAE3] pt-2.5">
                            <dt className="text-xs font-medium text-[#555E5B]">
                              Active Monthly Retainers
                            </dt>
                            <dd className="font-bold text-[#143D32]">
                              {formatInr(data.agency.monthlyRetainerInr)}
                            </dd>
                          </div>
                        )}
                    </dl>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {role === "admin" && (
                        <Link
                          href={`${gtmBase}?section=founder`}
                          className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                        >
                          Agency KPIs
                        </Link>
                      )}
                      <Link
                        href={`${gtmBase}?section=acquisition`}
                        className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                      >
                        Agency Leads
                      </Link>
                      <Link
                        href={`${gtmBase}?section=audits`}
                        className="rounded-xl border border-[#DCD9CF] bg-[#F5F4F0] px-3 py-1.5 text-xs font-semibold text-[#143D32] no-underline hover:border-[#6E9B87] hover:bg-white"
                      >
                        Growth Audits
                      </Link>
                    </div>
                  </section>
                )}

                <section
                  aria-label="Recent enquiries"
                  className="rounded-2xl border border-[#DCD9CF] bg-white p-5"
                >
                  <div className="flex items-center justify-between border-b border-[#ECEAE3] pb-3">
                    <h2 className="text-base font-bold text-[#181C1B]">
                      Recent Enquiries
                    </h2>
                    <Link
                      href={`${basePath}/enquiries`}
                      className="text-xs font-semibold text-[#143D32] hover:underline"
                    >
                      View all →
                    </Link>
                  </div>
                  {data.attention.recentEnquiries.length === 0 ? (
                    <p className="py-5 text-xs text-[#555E5B]">
                      No inbound enquiries yet. Visitors who complete a scan or
                      unlock request will appear here.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#ECEAE3] pt-1">
                      {data.attention.recentEnquiries.map((lead) => (
                        <li key={lead.id} className="py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[#181C1B]">
                              {lead.company || lead.name || lead.email}
                            </span>
                            <span className="shrink-0 text-[11px] text-[#555E5B]">
                              {shortDate(lead.createdAt)}
                            </span>
                          </div>
                          <p className="truncate text-[11px] text-[#555E5B]">
                            {lead.name ? `${lead.name} · ` : ""}
                            {lead.email}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>

            {/* Active Clients Grid */}
            <section
              aria-label="Active client workspaces"
              className="rounded-2xl border border-[#DCD9CF] bg-white p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEAE3] pb-3.5">
                <div>
                  <h2 className="text-base font-bold text-[#181C1B]">
                    Client Workspaces
                  </h2>
                  <p className="text-xs text-[#555E5B]">
                    Jump directly into a client&apos;s strategy, outreach,
                    deals, or delivery portal.
                  </p>
                </div>
                <Link
                  href={`${basePath}/campaigns`}
                  className="text-xs font-semibold text-[#143D32] hover:underline"
                >
                  Open all campaigns →
                </Link>
              </div>

              {data.clients.length === 0 ? (
                <div className="flex flex-col items-start gap-3 py-8 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-[#181C1B]">
                      No client workspaces assigned yet
                    </p>
                    <p className="text-xs text-[#555E5B]">
                      Onboard your first client or ask an Admin to assign a
                      workspace to you.
                    </p>
                  </div>
                  <Link
                    href={`${basePath}/onboarding`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#143D32] px-4 py-2 text-xs font-semibold text-white no-underline hover:bg-[#0F2E26]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Onboard First Client</span>
                  </Link>
                </div>
              ) : (
                <div className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {data.clients.map((client) => (
                    <article
                      key={client.id}
                      className="flex flex-col justify-between rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/55 p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#181C1B]">
                            {client.name}
                          </h3>
                          <span className="shrink-0 rounded-md border border-[#DCD9CF] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#143D32]">
                            {client.mode === "assisted"
                              ? "Assisted"
                              : "Managed"}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-[#555E5B]">
                          {client.strategyApproved
                            ? "Client Strategy approved"
                            : client.hasStrategy
                              ? "Client Strategy in draft"
                              : "Strategy setup needed"}
                          {" · "}
                          {client.activeDealsCount}{" "}
                          {client.activeDealsCount === 1
                            ? "active deal"
                            : "active deals"}
                        </p>
                        {(client.pendingApprovalsCount > 0 ||
                          client.openTasksCount > 0) && (
                          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                            {client.pendingApprovalsCount > 0 && (
                              <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                                {client.pendingApprovalsCount} awaiting approval
                              </span>
                            )}
                            {client.openTasksCount > 0 && (
                              <span className="rounded-md bg-white px-2 py-0.5 font-medium text-[#181C1B]">
                                {client.openTasksCount} open{" "}
                                {client.openTasksCount === 1 ? "task" : "tasks"}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#ECEAE3] pt-3">
                        <Link
                          href={`${gtmBase}?section=dna&clientId=${encodeURIComponent(client.id)}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#143D32] no-underline hover:border-[#6E9B87]"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Strategy</span>
                        </Link>
                        <Link
                          href={`${gtmBase}?section=sales&clientId=${encodeURIComponent(client.id)}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#143D32] no-underline hover:border-[#6E9B87]"
                        >
                          <Handshake className="h-3 w-3" />
                          <span>Outreach &amp; Deals</span>
                        </Link>
                        <Link
                          href={`${gtmBase}?section=delivery&clientId=${encodeURIComponent(client.id)}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DCD9CF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#143D32] no-underline hover:border-[#6E9B87]"
                        >
                          <span>Portal</span>
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
