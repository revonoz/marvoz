import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type { LeadSubmission } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const LEADS_FILE = path.join(DATA_DIR, "leads.json");

interface LeadsStore {
  leads: LeadSubmission[];
}

let writeLock: Promise<void> = Promise.resolve();

async function ensureLeadsFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(LEADS_FILE);
  } catch {
    await fs.writeFile(LEADS_FILE, JSON.stringify({ leads: [] }, null, 2), "utf8");
  }
}

async function readLeads(): Promise<LeadsStore> {
  await ensureLeadsFile();
  const raw = await fs.readFile(LEADS_FILE, "utf8");
  try {
    const parsed = JSON.parse(raw) as LeadsStore;
    return Array.isArray(parsed?.leads) ? parsed : { leads: [] };
  } catch {
    return { leads: [] };
  }
}

async function writeLeads(store: LeadsStore): Promise<void> {
  await ensureLeadsFile();
  const tmpPath = `${LEADS_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tmpPath, LEADS_FILE);
}

export async function saveLead(input: {
  reportId: string;
  domain: string;
  companyName: string;
  email: string;
  name: string;
}): Promise<LeadSubmission> {
  const lead: LeadSubmission = {
    id: crypto.randomUUID(),
    reportId: input.reportId,
    domain: input.domain,
    companyName: input.companyName,
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    createdAt: new Date().toISOString(),
  };

  const next = writeLock.then(async () => {
    const store = await readLeads();
    store.leads = [lead, ...store.leads].slice(0, 500);
    await writeLeads(store);
  });
  writeLock = next.catch(() => {});
  await next;
  return lead;
}

export async function listLeads(limit = 50): Promise<LeadSubmission[]> {
  const store = await readLeads();
  return store.leads.slice(0, limit);
}
