"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Trash2 } from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import { getGradeBadgeClass } from "@/components/ScoreRing";
import type { InviteCode, ReportSummary } from "@/lib/types";

export function ReportsModule() {
  const { expireSession, basePath } = useAdminSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const selectedCodeFilter = searchParams.get("code") || "ALL";

  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [reports, setReports] = useState<ReportSummary[]>();
  const [query, setQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/invites");
      const data = (await res.json()) as {
        invites?: InviteCode[];
        reports?: ReportSummary[];
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not load company reports.");
      setInvites(data.invites || []);
      setReports(data.reports || []);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(
          e instanceof Error ? e.message : "Could not load company reports.",
        );
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  const reportsByCode = useMemo(() => {
    const groups = new Map<string, ReportSummary[]>();
    for (const report of reports || []) {
      const code = (report.inviteCode || "LEGACY_UNKNOWN").toUpperCase();
      const group = groups.get(code);
      if (group) group.push(report);
      else groups.set(code, [report]);
    }
    return groups;
  }, [reports]);

  const inviteLookup = useMemo(
    () => new Map(invites.map((i) => [i.code.toUpperCase(), i])),
    [invites],
  );

  const codeOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of [...invites.map((i) => i.code), ...reportsByCode.keys()]) {
      const upper = c.toUpperCase();
      if (!seen.has(upper)) {
        seen.add(upper);
        list.push(c);
      }
    }
    return list;
  }, [invites, reportsByCode]);

  const term = query.trim().toLowerCase();
  const baseReports =
    selectedCodeFilter === "ALL"
      ? reports || []
      : reportsByCode.get(selectedCodeFilter.toUpperCase()) || [];
  const visibleReports = baseReports.filter(
    (r) =>
      !term ||
      [r.companyName, r.domain, r.industry, r.inviteCode]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term),
  );

  function selectCode(code: string) {
    router.replace(
      code === "ALL"
        ? `${basePath}/reports`
        : `${basePath}/reports?code=` + encodeURIComponent(code),
      { scroll: false },
    );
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
    setError("");
    try {
      const res = await adminFetch(
        `/api/admin/reports?id=${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) throw Error();
      setReports((prev) => (prev ? prev.filter((r) => r.id !== id) : prev));
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not delete this report. Reload and retry.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleClearAllReports() {
    if (!reports || reports.length === 0) return;
    if (
      !window.confirm(
        `Delete ALL ${reports.length} stored report(s)? This permanently clears all search history, research and account notes. Enquiries stay on file. This cannot be undone.`,
      )
    ) {
      return;
    }
    setClearingAll(true);
    setError("");
    try {
      const res = await adminFetch("/api/admin/reports?all=true", {
        method: "DELETE",
      });
      if (!res.ok) throw Error();
      setReports([]);
      selectCode("ALL");
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not clear the reports. Reload and retry.");
    } finally {
      setClearingAll(false);
    }
  }

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Audit history</div>
          <h2>Company reports</h2>
        </div>
        <div className="row">
          <button type="button" className="gtm-btn" onClick={() => void load()}>
            Refresh
          </button>
          <button
            type="button"
            disabled={!reports || reports.length === 0 || clearingAll}
            onClick={handleClearAllReports}
            className="gtm-btn text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearingAll ? "Clearing..." : "Clear All Reports"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {!reports ? (
        <p>Loading reports…</p>
      ) : (
        <section className="sheet space-y-4">
          <div className="fields items-end">
            <label>
              Search company, domain or industry
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter reports"
              />
            </label>
            <div className="text-xs text-[#555E5B]">
              Showing {visibleReports.length} of {reports.length} unredacted
              audits
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              className="gtm-btn"
              aria-pressed={selectedCodeFilter === "ALL"}
              onClick={() => selectCode("ALL")}
            >
              All Codes ({reports.length})
            </button>
            {codeOptions.map((code) => {
              const invMatch = inviteLookup.get(code.toUpperCase());
              const count = reportsByCode.get(code.toUpperCase())?.length || 0;
              return (
                <button
                  key={code}
                  type="button"
                  className="gtm-btn font-mono"
                  aria-pressed={
                    selectedCodeFilter.toUpperCase() === code.toUpperCase()
                  }
                  onClick={() => selectCode(code)}
                >
                  {code}
                  {invMatch ? ` (${invMatch.label})` : ""} · {count}
                </button>
              );
            })}
          </div>

          {visibleReports.length === 0 ? (
            <p>No reports match the selected workspace.</p>
          ) : (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Industry</th>
                    <th>Invite code</th>
                    <th>Score</th>
                    <th>Date</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleReports.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="font-semibold">{r.companyName}</span>
                        <small>{r.domain}</small>
                      </td>
                      <td>{r.industry || "B2B"}</td>
                      <td className="font-mono">
                        {r.inviteCode || "LEGACY_UNKNOWN"}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getGradeBadgeClass(r.grade)}`}
                        >
                          {r.overallScore}/100 ({r.grade})
                        </span>
                      </td>
                      <td>{new Date(r.createdAt).toLocaleString()}</td>
                      <td className="text-right">
                        <div className="row justify-end">
                          <Link href={`/report/${r.id}`} className="gtm-btn">
                            Open report <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                          <Link
                            href={
                              basePath +
                              "/prospects?report=" +
                              encodeURIComponent(r.id)
                            }
                            className="gtm-btn"
                          >
                            Dossier
                          </Link>
                          <button
                            type="button"
                            disabled={deletingId === r.id}
                            onClick={() =>
                              handleDeleteReport(r.id, r.companyName)
                            }
                            className="gtm-btn text-red-700"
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
      )}
    </div>
  );
}
