import fs from "fs/promises";
import path from "path";
import type { ClientSession } from "./auth";
import type { FullReport, ReportSummary } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const REPORTS_FILE = path.join(DATA_DIR, "reports.json");

interface ReportsStore {
  reports: FullReport[];
}

let writeLock: Promise<void> = Promise.resolve();

async function ensureStoreFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(REPORTS_FILE);
  } catch {
    await fs.writeFile(REPORTS_FILE, JSON.stringify({ reports: [] }, null, 2), "utf8");
  }
}

async function readStore(): Promise<ReportsStore> {
  await ensureStoreFile();
  const raw = await fs.readFile(REPORTS_FILE, "utf8");
  try {
    const parsed = JSON.parse(raw) as ReportsStore;
    return Array.isArray(parsed?.reports) ? parsed : { reports: [] };
  } catch {
    return { reports: [] };
  }
}

async function writeStore(store: ReportsStore): Promise<void> {
  await ensureStoreFile();
  const tmpPath = `${REPORTS_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store), "utf8");
  await fs.rename(tmpPath, REPORTS_FILE);
}

export function stripReportForClient(report: FullReport): FullReport {
  const { adminPlaybook: _omit, ...safeScoring } = report.scoring;
  void _omit;
  return {
    ...report,
    scoring: safeScoring,
  };
}

export function canSessionAccessReport(
  report: FullReport,
  session: Pick<ClientSession, "isAdmin" | "sessionId">
): boolean {
  if (session.isAdmin) return true;
  if (!session.sessionId || !report.ownerSessionId) return false;
  return report.ownerSessionId === session.sessionId;
}

export async function saveReport(report: FullReport): Promise<FullReport> {
  const run = async (): Promise<FullReport> => {
    const store = await readStore();
    // Privacy: compute scoreDelta ONLY against prior reports owned by the SAME session
    const prev = report.ownerSessionId
      ? store.reports.find(
          (r) =>
            r.ownerSessionId === report.ownerSessionId &&
            r.target.rootDomain.toLowerCase() === report.target.rootDomain.toLowerCase() &&
            r.id !== report.id
        )
      : undefined;

    const enriched: FullReport = prev
      ? {
          ...report,
          previousReportId: prev.id,
          previousScore: prev.scoring.overallScore,
          scoreDelta: report.scoring.overallScore - prev.scoring.overallScore,
        }
      : report;

    const filtered = store.reports.filter((r) => r.id !== enriched.id);
    store.reports = [enriched, ...filtered].slice(0, 100);
    await writeStore(store);
    return enriched;
  };

  let saved!: FullReport;
  const next = writeLock.then(async () => {
    saved = await run();
  });
  writeLock = next.catch(() => {});
  await next;
  return saved;
}

export async function getReport(id: string): Promise<FullReport | null> {
  const store = await readStore();
  return store.reports.find((r) => r.id === id) || null;
}

export async function listReports(limit = 12, ownerSessionId?: string | null): Promise<ReportSummary[]> {
  const store = await readStore();
  const visible = ownerSessionId
    ? store.reports.filter((r) => r.ownerSessionId === ownerSessionId)
    : [];
  return visible.slice(0, limit).map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    domain: r.target.domain,
    companyName: r.target.companyName,
    overallScore: r.scoring.overallScore,
    grade: r.scoring.grade,
    mode: r.scoring.mode,
    scoreDelta: r.scoreDelta,
    competitorCount: r.competitors?.length || 0,
    inviteCode: r.inviteCode,
    industry: r.scoring?.companyProfile?.industry,
  }));
}

export async function listAllReportsForAdmin(
  limit = 100,
  inviteCode?: string
): Promise<ReportSummary[]> {
  const store = await readStore();
  const filterCode = (inviteCode || "").trim().toUpperCase();
  const visible = filterCode
    ? store.reports.filter((r) => (r.inviteCode || "UNKNOWN").toUpperCase() === filterCode)
    : store.reports;
  return visible.slice(0, limit).map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    domain: r.target.domain,
    companyName: r.target.companyName,
    overallScore: r.scoring.overallScore,
    grade: r.scoring.grade,
    mode: r.scoring.mode,
    scoreDelta: r.scoreDelta,
    competitorCount: r.competitors?.length || 0,
    inviteCode: r.inviteCode || "LEGACY_UNKNOWN",
    industry: r.scoring?.companyProfile?.industry || "B2B",
  }));
}

export async function getPreviousReportForDomain(
  rootDomain: string,
  ownerSessionId: string,
  excludeId?: string
): Promise<FullReport | null> {
  const store = await readStore();
  return (
    store.reports.find(
      (r) =>
        r.ownerSessionId === ownerSessionId &&
        r.target.rootDomain.toLowerCase() === rootDomain.toLowerCase() &&
        r.id !== excludeId
    ) || null
  );
}

export async function deleteReport(id: string): Promise<boolean> {
  let deleted = false;
  const next = writeLock.then(async () => {
    const store = await readStore();
    const before = store.reports.length;
    store.reports = store.reports.filter((r) => r.id !== id);
    if (store.reports.length !== before) {
      await writeStore(store);
      deleted = true;
    }
  });
  writeLock = next.catch(() => {});
  await next;
  return deleted;
}

export async function clearAllReports(): Promise<number> {
  let deletedCount = 0;
  const next = writeLock.then(async () => {
    const store = await readStore();
    deletedCount = store.reports.length;
    store.reports = [];
    await writeStore(store);
  });
  writeLock = next.catch(() => {});
  await next;
  return deletedCount;
}
