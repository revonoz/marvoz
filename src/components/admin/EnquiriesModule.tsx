"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { LeadSubmission } from "@/lib/types";

export function EnquiriesModule() {
  const { expireSession, basePath } = useAdminSession();
  const [leads, setLeads] = useState<LeadSubmission[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await adminFetch("/api/admin/invites");
      const data = (await res.json()) as {
        leads?: LeadSubmission[];
        error?: string;
      };
      if (!res.ok) throw Error(data.error || "Could not load enquiries.");
      setLeads(data.leads || []);
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else
        setError(e instanceof Error ? e.message : "Could not load enquiries.");
    }
  }, [expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  const term = query.trim().toLowerCase();
  const matches = (leads || []).filter(
    (l) =>
      !term ||
      [
        l.name,
        l.email,
        l.visitorCompany,
        l.role,
        l.companyName,
        l.domain,
        l.requestType,
        l.challenge,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term),
  );

  return (
    <div className="sales">
      <div className="row justify-between">
        <div>
          <div className="kicker">Inbound requests</div>
          <h2>Enquiries</h2>
        </div>
        <button type="button" className="gtm-btn" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {!leads ? (
        <p>Loading enquiries…</p>
      ) : (
        <>
          <div className="fields">
            <div className="sheet">
              <small>Total captured</small>
              <strong className="text-3xl text-[#143D32]">
                {leads.length}
              </strong>
            </div>
            <div className="sheet">
              <small>Showing</small>
              <strong className="text-3xl text-[#143D32]">
                {matches.length}
              </strong>
            </div>
          </div>

          <section className="sheet space-y-4">
            <label>
              Find by prospect, email, company or challenge
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search enquiries"
              />
            </label>

            {matches.length === 0 ? (
              <p>
                {leads.length === 0
                  ? "No meeting requests submitted yet."
                  : "No enquiries match your search."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      <th>Prospect</th>
                      <th>Contact</th>
                      <th>Request</th>
                      <th>Audited company</th>
                      <th>Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((l) => {
                      const affiliation = [l.role, l.visitorCompany]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <tr key={l.id}>
                          <td>
                            <span className="font-semibold">{l.name}</span>
                            {affiliation && <small>{affiliation}</small>}
                          </td>
                          <td>
                            <span>{l.email}</span>
                            {(l.phone || l.preference) && (
                              <small>
                                {[l.phone, l.preference]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            )}
                          </td>
                          <td className="max-w-xs whitespace-normal">
                            <span>{l.requestType || "Strategy enquiry"}</span>
                            {l.challenge && <small>{l.challenge}</small>}
                          </td>
                          <td>
                            <Link
                              href={
                                basePath +
                                "/prospects?report=" +
                                encodeURIComponent(l.reportId)
                              }
                              className="inline-flex items-center gap-1.5"
                            >
                              <Building2 className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {l.companyName} ({l.domain})
                              </span>
                            </Link>
                          </td>
                          <td>{new Date(l.createdAt).toLocaleString()}</td>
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
    </div>
  );
}
