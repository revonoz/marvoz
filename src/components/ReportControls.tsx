"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ArrowLeft,
  MessageSquare,
  Printer,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { runScan } from "@/lib/scanClient";
import type { AnalysisRequest } from "@/lib/types";
const AnalystDrawer = dynamic(
  () => import("./AnalystDrawer").then((m) => m.AnalystDrawer),
  { ssr: false },
);
export function CopySnippetButton({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // ignore
        }
      }}
      className="no-print inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-600" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
      {copied ? "Copied" : label}
    </button>
  );
}

export function ReportControls({
  id,
  admin,
  dashboardHref = "/admin",
  dashboardLabel = "Admin",
  preview,
  shared,
  name,
  input,
}: {
  preview?: boolean;
  id: string;
  admin: boolean;
  dashboardHref?: string;
  dashboardLabel?: string;
  shared: boolean;
  name: string;
  input: AnalysisRequest;
}) {
  const router = useRouter();
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);
  const [drawer, setDrawer] = useState<"idle" | "open" | "closed">("idle");
  const [share, setShare] = useState(false);
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  async function rescan() {
    cancel.current = new AbortController();
    setScanning(true);
    setMessage("Starting scan…");
    try {
      const next = await runScan(
        input,
        (p) => {
          const current = Object.values(p)
            .filter((e) => e.status === "running")
            .at(-1);
          setMessage(current?.message || "Saving the audit…");
        },
        cancel.current.signal,
      );
      setMessage("");
      router.push("/report/" + next);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setScanning(false);
    }
  }
  async function change(remove = false) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/reports/" + id + "/share", {
        method: remove ? "DELETE" : "POST",
      });
      if (!response.ok) throw Error();
      setLink(
        remove
          ? ""
          : location.origin + "/share/" + (await response.json()).token,
      );
      if (remove) setMessage("Shared access revoked.");
    } catch {
      setMessage("Could not change access. Sign in again and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="apple-chrome no-print sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          {shared ? (
            <strong className="text-sm">Marvoz · Read-only report</strong>
          ) : (
            <Link className="gtm-btn" href={admin ? dashboardHref : "/"}>
              <ArrowLeft size={14} />
              {admin ? dashboardLabel : "Workspace"}
            </Link>
          )}
          <div className="flex flex-wrap gap-2">
            {!shared && (
              <>
                <button
                  className="gtm-btn"
                  disabled={scanning}
                  onClick={rescan}
                >
                  <RefreshCw
                    size={14}
                    className={scanning ? "animate-spin" : ""}
                  />
                  {scanning ? "Scanning…" : "Re-scan"}
                </button>
                <button
                  className="gtm-btn"
                  onClick={() => setShare((v) => !v)}
                  aria-expanded={share}
                >
                  <Share2 size={14} />
                  Share
                </button>
              </>
            )}
            <button className="gtm-btn" onClick={() => window.print()}>
              <Printer size={14} />
              Export PDF
            </button>
            {!shared && !admin && (
              <a href="#meeting-gate" className="gtm-btn">
                Strategy call
              </a>
            )}
            {!shared && !preview && (
              <button
                className="gtm-btn primary"
                onClick={() => setDrawer("open")}
              >
                <MessageSquare size={15} />
                Ask the analyst
              </button>
            )}
          </div>
          {share && (
            <div className="w-full rounded-xl border border-[#DCD9CF] bg-white p-4 text-xs">
              <button
                className="float-right"
                aria-label="Close sharing"
                onClick={() => setShare(false)}
              >
                <X size={16} />
              </button>
              <strong>Share a read-only diagnostic report</strong>
              <p className="my-2">
                Anyone with the link can read the findings for seven days.
                Internal diagnostics, score evidence, chat and the private
                playbook stay hidden. Creating a link replaces the previous one.
              </p>
              {link && (
                <div className="mb-2 flex gap-2">
                  <input
                    aria-label="Share URL"
                    className="min-w-0 grow rounded-lg border p-2"
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                  <CopySnippetButton text={link} label="Copy link" />
                </div>
              )}
              <button
                className="gtm-btn primary"
                disabled={busy}
                onClick={() => change()}
              >
                Create link
              </button>{" "}
              <button
                className="gtm-btn"
                disabled={busy}
                onClick={() => change(true)}
              >
                Revoke link
              </button>
            </div>
          )}
          {message && (
            <p role="status" className="w-full text-xs">
              {message}
            </p>
          )}
        </div>
      </header>
      {drawer !== "idle" && !shared && (
        <AnalystDrawer
          key={id}
          admin={admin}
          open={drawer === "open"}
          onClose={() => setDrawer("closed")}
          reportId={id}
          companyName={name}
        />
      )}
    </>
  );
}
