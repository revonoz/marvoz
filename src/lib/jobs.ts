import { withReport } from "./sales/meter";
import { randomUUID } from "node:crypto";
import { db, transaction } from "./db";
import { analyze } from "./analyze";
import { getReport, saveReport } from "./storage";
import type { AnalysisRequest, ProgressEvent } from "./types";

const staleMs = 180000;
export function enqueue(owner: string, input: AnalysisRequest, invite: string, reportOwner?: string) {
  const id = randomUUID();
  transaction((sql) => {
    sql.prepare("DELETE FROM jobs WHERE updated<? AND state IN ('complete','failed')").run(Date.now() - 86400000);
    sql
      .prepare("INSERT INTO jobs VALUES(?,?,?,'{}','queued',?,NULL)")
      .run(id, owner, JSON.stringify({ input, invite, reportOwner }), Date.now());
  });
  return id;
}
export function readJob(owner: string, id?: string) {
  const row = db()
    .prepare(
      "SELECT id,state,progress,updated FROM jobs WHERE owner=? AND (? IS NULL OR id=?) ORDER BY (state IN (\'running\',\'queued\')) DESC, updated DESC LIMIT 1",
    )
    .get(owner, id || null, id || null);
  if (!row) return null;
  const { visibility, ...progress } = JSON.parse(String(row.progress)) as Record<string, ProgressEvent>;
  return {
    id: String(row.id),
    state: String(row.state),
    progress,
    stale: row.state === "queued" || (row.state === "running" && Number(row.updated) < Date.now() - staleMs),
  };
}
export async function executeJob(id: string, notify?: (e: ProgressEvent) => void) {
  const sql = db(),
    lease = randomUUID();
  const job = sql
    .prepare(
      "UPDATE jobs SET state='running',lease=?,updated=? WHERE id=? AND (state='queued' OR (state='running' AND updated<?)) RETURNING owner,input",
    )
    .get(lease, Date.now(), id, Date.now() - staleMs);
  if (!job) return;
  const events: Record<string, ProgressEvent> = {};
  const send = (event: ProgressEvent) => {
    if (events.error || events.complete) return;
    events[event.step] = event;
    sql
      .prepare("UPDATE jobs SET progress=?,state=?,updated=? WHERE id=? AND lease=?")
      .run(
        JSON.stringify(events),
        event.step === "error" ? "failed" : event.step === "complete" ? "complete" : "running",
        Date.now(),
        id,
        lease,
      );
    notify?.(event);
  };
  try {
    const { input, invite, reportOwner } = JSON.parse(String(job.input));
    if (!(await getReport(id))) {
      const { report, images } = await withReport(id, () =>
        analyze(input, reportOwner || String(job.owner), invite, id, send),
      );
      if (!sql.prepare("SELECT 1 FROM jobs WHERE id=? AND lease=?").get(id, lease)) return;
      await saveReport(report, images);
    }
    send({ step: "complete", status: "done", reportId: id, message: "Report ready" });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const message =
      /^(Insufficient homepage|This domain|A public website|Please enter|Could not |Invalid URL|Free webmail|Social network|Personal blog|Only HTTP|Localhost)/.test(
        raw,
      )
        ? raw.slice(0, 240)
        : "Analysis could not complete. Check the domain and retry.";
    send({ step: "error", status: "error", message, error: message });
  }
}
