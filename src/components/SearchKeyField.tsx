"use client";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import {
  AdminUnauthorizedError,
  adminFetch,
  useAdminSession,
} from "@/components/admin/AdminShell";
import type { EnrichmentProvider } from "@/lib/webSearch";

export function SearchKeyField({
  provider,
  status,
  onStatus,
}: {
  provider: EnrichmentProvider;
  status: string;
  onStatus: (s: string) => void;
}) {
  const { expireSession } = useAdminSession();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const name =
    provider === "serpapi"
      ? "SerpApi"
      : provider === "firecrawl"
        ? "Firecrawl"
        : provider === "hunter"
          ? "Hunter.io"
          : provider === "apollo"
            ? "Apollo.io"
            : "Exa";
  const configured = status === "encrypted" || status === "environment";
  async function submit(action: "save" | "test" | "remove") {
    if (
      action === "remove" &&
      !window.confirm(
        "Remove the " + name + " key and disable its environment fallback?",
      )
    )
      return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await adminFetch(
        "/api/admin/ai-config?provider=" + provider,
        {
          method: action === "remove" ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json" },
          body:
            action === "remove"
              ? undefined
              : JSON.stringify({ action, apiKey: draft.trim() || undefined }),
        },
      );
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Could not update key.");
        return;
      }
      onStatus(data.status);
      if (action !== "test") setDraft("");
      setMessage(
        action === "remove"
          ? "Key removed."
          : action === "save"
            ? "Key verified and saved."
            : draft.trim()
              ? "Test passed. Save to use this key."
              : "Saved key works.",
      );
    } catch (e) {
      if (e instanceof AdminUnauthorizedError) expireSession();
      else setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0] p-4">
      <label
        htmlFor={provider + "-secret"}
        className="flex items-center gap-2 text-sm font-semibold"
      >
        <KeyRound size={16} />
        {name} API key
        <span className="ml-auto text-xs font-medium text-[#555E5B]">
          {provider === "serpapi"
            ? "Primary social & LinkedIn discovery"
            : provider === "firecrawl"
              ? "Website crawling & extraction"
              : provider === "hunter"
                ? "Work email waterfall (Step 1)"
                : provider === "apollo"
                  ? "Work email waterfall (Step 2)"
                  : "Primary web search"}
        </span>
      </label>
      <p className="mt-1 text-xs text-[#555E5B]">
        {status === "encrypted"
          ? "Encrypted key saved."
          : status === "environment"
            ? "Using the server environment key."
            : status === "unreadable" || status === "invalid"
              ? "Key unavailable. Replace it below."
              : status === "disabled"
                ? "Disabled."
                : "No key configured."}
        {provider === "serpapi" &&
          " Testing validates the account without using a Google search credit."}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <input
          id={provider + "-secret"}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          style={{ marginTop: 0 }}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value);
            setError("");
            setMessage("");
          }}
          placeholder={
            configured
              ? "Paste a replacement key"
              : "Paste your " + name + " API key"
          }
        />
        <div className="row">
          <button
            type="button"
            className="gtm-btn"
            disabled={busy || (!configured && !draft.trim())}
            onClick={() => submit("test")}
          >
            Test key
          </button>
          <button
            type="button"
            className="gtm-btn primary"
            disabled={busy || !draft.trim()}
            onClick={() => submit("save")}
          >
            {busy
              ? "Working…"
              : configured
                ? "Verify & replace"
                : "Verify & save"}
          </button>
          <button
            type="button"
            className="gtm-btn text-red-700"
            disabled={
              busy || !status || ["missing", "disabled"].includes(status)
            }
            onClick={() => submit("remove")}
          >
            Remove key
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-2 text-xs text-emerald-700">
          {message}
        </p>
      )}
    </div>
  );
}
