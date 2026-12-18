import { randomUUID } from "node:crypto";
import { db } from "../db";
import { getReport } from "../storage";
import { withReport, policy } from "./meter";
import { enrich } from "./research";
import { runNextResearchRow } from "./researchStore";
import { runGtmTicks } from "../gtm/scheduler";

export async function runNext() {
  const lease = randomUUID(),
    now = Date.now();
  const sql = db();
  const row = sql
    .prepare(
      "UPDATE private_research SET lease=?,state='running',updated=?,attempt=attempt+1 WHERE report=(SELECT report FROM private_research AS q WHERE (q.state='queued' OR (q.state='running' AND q.updated<?)) AND NOT EXISTS (SELECT 1 FROM private_research busy WHERE busy.domain=q.domain AND busy.state='running' AND busy.updated>=?) ORDER BY q.updated LIMIT 1) RETURNING report,domain,extended,attempt",
    )
    .get(lease, now, now - 240000, now - 240000);
  if (!row) return false;
  const id = String(row.report);
  try {
    const r = await getReport(id);
    if (!r) throw Error();
    const ttl = policy().hours * 3600000;
    const recent =
      ttl > 0 &&
      !row.extended &&
      sql
        .prepare(
          "SELECT body FROM private_research WHERE domain=? AND report<>? AND state='ready' AND json_extract(body,'$.checked')>? ORDER BY json_extract(body,'$.checked') DESC LIMIT 1",
        )
        .get(row.domain, id, new Date(now - ttl).toISOString());
    let body: string;
    if (recent && recent.body) {
      const previous = JSON.parse(String(recent.body));
      const { baseFacts } = await import("./research");
      previous.facts = [
        ...baseFacts(r),
        ...previous.facts.filter(
          (f: { observed: string }) => f.observed === previous.checked,
        ),
      ];
      body = JSON.stringify(previous);
    } else
      body = JSON.stringify(
        await withReport(id, () => enrich(r, !!row.extended)),
      );
    sql
      .prepare(
        "UPDATE private_research SET state='ready',body=?,updated=?,lease=NULL WHERE report=? AND lease=?",
      )
      .run(body, Date.now(), id, lease);
  } catch {
    sql
      .prepare(
        "UPDATE private_research SET state=?,updated=?,lease=NULL WHERE report=? AND lease=?",
      )
      .run(
        Number(row.attempt) < 3 ? "queued" : "failed",
        Date.now(),
        id,
        lease,
      );
  }
  return true;
}
export function startWorker() {
  const global = globalThis as typeof globalThis & {
    marvozWorker?: NodeJS.Timeout;
  };
  if (global.marvozWorker) return;
  let running = false;
  global.marvozWorker = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runNext();
      await runNextResearchRow();
    } catch {
      console.error("Private research queue unavailable");
    }
    try {
      await runGtmTicks();
    } catch {
      console.error("GTM scheduler tick unavailable");
    } finally {
      running = false;
    }
  }, 5000);
  global.marvozWorker.unref();
}
