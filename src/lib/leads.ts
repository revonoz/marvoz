import crypto from "node:crypto";
import { db } from "./db";
import type { LeadSubmission } from "./types";

export async function saveLead(input: Omit<LeadSubmission, "id" | "createdAt">) {
  const lead = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  db().prepare("INSERT INTO leads VALUES(?,?,?)").run(lead.id, lead.createdAt, JSON.stringify(lead));
  return lead;
}
export async function listLeads(limit = 50): Promise<LeadSubmission[]> {
  return db()
    .prepare("SELECT body FROM leads ORDER BY created DESC,rowid DESC LIMIT ?")
    .all(limit)
    .map((r) => JSON.parse(String(r.body)));
}
