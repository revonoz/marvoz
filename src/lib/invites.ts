import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type { InviteCode } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const INVITES_FILE = path.join(DATA_DIR, "invites.json");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // excludes ambiguous 0/O/1/I

interface InvitesStore {
  invites: InviteCode[];
}

let writeLock: Promise<void> = Promise.resolve();

function randomChunk(len: number): string {
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

async function ensureInvitesFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(INVITES_FILE);
  } catch {
    await fs.writeFile(INVITES_FILE, JSON.stringify({ invites: [] }, null, 2), "utf8");
  }
}

async function readStore(): Promise<InvitesStore> {
  await ensureInvitesFile();
  const raw = await fs.readFile(INVITES_FILE, "utf8");
  try {
    const parsed = JSON.parse(raw) as InvitesStore;
    return Array.isArray(parsed?.invites) ? parsed : { invites: [] };
  } catch {
    return { invites: [] };
  }
}

async function writeStore(store: InvitesStore): Promise<void> {
  await ensureInvitesFile();
  const tmpPath = `${INVITES_FILE}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tmpPath, INVITES_FILE);
}

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  let result!: T;
  let caught: unknown;
  let hasError = false;
  const next = writeLock.then(async () => {
    try {
      result = await fn();
    } catch (err) {
      hasError = true;
      caught = err;
    }
  });
  writeLock = next.catch(() => {});
  return next.then(() => {
    if (hasError) throw caught;
    return result;
  });
}

export function generateFormattedInviteCode(): string {
  return `INV-${randomChunk(4)}-${randomChunk(4)}`;
}

export async function createInviteCode(input: {
  label?: string;
  maxUses?: number | null;
  expiresInDays?: number | null;
}): Promise<InviteCode> {
  return withLock(async () => {
    const store = await readStore();
    const existingCodes = new Set(store.invites.map((i) => i.code));
    let code = generateFormattedInviteCode();
    while (existingCodes.has(code)) {
      code = generateFormattedInviteCode();
    }

    const now = Date.now();
    const expiresAt =
      input.expiresInDays && input.expiresInDays > 0
        ? new Date(now + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const maxUses =
      typeof input.maxUses === "number" && input.maxUses > 0 ? Math.floor(input.maxUses) : null;

    const invite: InviteCode = {
      id: crypto.randomUUID(),
      code,
      label: (input.label || "Private Client").trim().slice(0, 80),
      createdAt: new Date(now).toISOString(),
      expiresAt,
      maxUses,
      usesCount: 0,
      revoked: false,
    };

    store.invites = [invite, ...store.invites];
    await writeStore(store);
    return invite;
  });
}

export async function listInviteCodes(): Promise<InviteCode[]> {
  const store = await readStore();
  return store.invites;
}

export async function setInviteRevoked(id: string, revoked: boolean): Promise<InviteCode | null> {
  return withLock(async () => {
    const store = await readStore();
    const idx = store.invites.findIndex((i) => i.id === id);
    if (idx === -1) return null;
    store.invites[idx] = { ...store.invites[idx], revoked };
    await writeStore(store);
    return store.invites[idx];
  });
}

export async function redeemInviteCode(
  rawCode: string
): Promise<{ valid: boolean; invite?: InviteCode; reason?: string }> {
  const normalized = (rawCode || "").trim().toUpperCase();
  if (!normalized) return { valid: false, reason: "Invite code is required." };

  return withLock(async () => {
    const store = await readStore();
    const idx = store.invites.findIndex((i) => i.code.toUpperCase() === normalized);
    if (idx === -1) {
      return { valid: false, reason: "Invite code not found." };
    }

    const invite = store.invites[idx];
    if (invite.revoked) {
      return { valid: false, reason: "This invite code has been revoked by an admin." };
    }
    if (invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now()) {
      return { valid: false, reason: "This invite code has expired." };
    }
    if (invite.maxUses !== null && invite.usesCount >= invite.maxUses) {
      return { valid: false, reason: "This invite code has reached its maximum uses." };
    }

    const updated: InviteCode = { ...invite, usesCount: invite.usesCount + 1 };
    store.invites[idx] = updated;
    await writeStore(store);
    return { valid: true, invite: updated };
  });
}
