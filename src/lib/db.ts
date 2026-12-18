import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { FullReport, InviteCode, LeadSubmission } from "./types";

let connection: DatabaseSync | undefined;
export const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export function db() {
  if (connection) return connection;
  const directory = path.resolve(process.env.MARVOZ_DATA_DIR || "data");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(path.join(directory, "marvoz.sqlite"));
  try {
    sql.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, code TEXT UNIQUE, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, owner TEXT, domain TEXT, created TEXT, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS by_owner ON reports(owner, created DESC);
      CREATE INDEX IF NOT EXISTS by_site ON reports(owner, domain, created DESC);
      CREATE TABLE IF NOT EXISTS prospects(domain TEXT PRIMARY KEY,latest TEXT NOT NULL,updated TEXT NOT NULL,account TEXT NOT NULL DEFAULT '{}');
      CREATE TABLE IF NOT EXISTS private_research(report TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,domain TEXT NOT NULL, state TEXT NOT NULL, updated INTEGER NOT NULL,extended INTEGER DEFAULT 0,body TEXT,lease TEXT,attempt INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS research_queue ON private_research(state,updated);
      CREATE TABLE IF NOT EXISTS usage_log(id INTEGER PRIMARY KEY,report TEXT,provider TEXT,at INTEGER,status TEXT,cost REAL,tokens INTEGER);
      CREATE INDEX IF NOT EXISTS by_company_time ON reports(domain,created DESC);
      CREATE INDEX IF NOT EXISTS research_domain ON private_research(domain,state,updated);
      CREATE INDEX IF NOT EXISTS usage_report ON usage_log(report,provider);
      CREATE INDEX IF NOT EXISTS usage_month ON usage_log(provider,at);
      CREATE TABLE IF NOT EXISTS source_cache(key TEXT PRIMARY KEY,at INTEGER,body TEXT);
      CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY, created TEXT, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS leads_report ON leads(json_extract(body,'$.reportId'));
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, owner TEXT, invite TEXT, admin INTEGER, expires INTEGER, version TEXT);
      CREATE TABLE IF NOT EXISTS shares(hash TEXT PRIMARY KEY, report TEXT UNIQUE REFERENCES reports(id) ON DELETE CASCADE, expires INTEGER);
      CREATE TABLE IF NOT EXISTS limits(bucket TEXT, at INTEGER);
      CREATE INDEX IF NOT EXISTS by_time ON limits(at);
      CREATE INDEX IF NOT EXISTS by_bucket ON limits(bucket,at);
      CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY, cost REAL, expires INTEGER);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, owner TEXT, input TEXT, progress TEXT, state TEXT, updated INTEGER, lease TEXT);
      CREATE INDEX IF NOT EXISTS by_job_owner ON jobs(owner, updated DESC);
      CREATE TABLE IF NOT EXISTS captures(report TEXT REFERENCES reports(id) ON DELETE CASCADE, device TEXT, bytes BLOB, PRIMARY KEY(report,device));
      CREATE TABLE IF NOT EXISTS onboarding_links(
        id TEXT PRIMARY KEY,
        token TEXT UNIQUE NOT NULL,
        client_id TEXT NOT NULL,
        client_name TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        submitted_at TEXT,
        revoked INTEGER NOT NULL DEFAULT 0,
        body TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS onboarding_by_client ON onboarding_links(client_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS manager_codes(
        id TEXT PRIMARY KEY,
        code_hash TEXT UNIQUE NOT NULL,
        body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS research_tables(
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS research_rows(
        id TEXT PRIMARY KEY,
        table_id TEXT NOT NULL REFERENCES research_tables(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        company TEXT NOT NULL,
        website TEXT NOT NULL,
        domain TEXT NOT NULL,
        meta TEXT NOT NULL DEFAULT '{}',
        cells TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL DEFAULT 'idle',
        lease TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS research_rows_by_table ON research_rows(table_id, position);
      CREATE INDEX IF NOT EXISTS research_rows_by_state ON research_rows(state, updated_at);
      CREATE TABLE IF NOT EXISTS gtm_items(
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        target_id TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT '',
        due TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS gtm_items_client_kind ON gtm_items(client_id, kind, updated_at DESC);
      CREATE INDEX IF NOT EXISTS gtm_items_client_updated ON gtm_items(client_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS gtm_items_client_target ON gtm_items(client_id, target_id);
      CREATE TABLE IF NOT EXISTS gtm_audit(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS gtm_audit_client_at ON gtm_audit(client_id, at DESC);
    `);
    sql.exec("BEGIN IMMEDIATE");
    if (!sql.prepare("SELECT 1 FROM settings WHERE name='imported'").get()) {
      // Never silently replace unreadable stores. Roll back the whole import.
      const read = (name: string) => {
        const file = path.join(directory, name + ".json");
        if (!fs.existsSync(file)) return undefined;
        const value = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value))
          throw Error("Invalid " + name + " store");
        return value;
      };
      const rows = <T>(name: string): T[] => {
        const store = read(name);
        if (!store) return [];
        if (!Array.isArray(store[name]))
          throw Error("Invalid " + name + " records");
        return store[name].slice().reverse();
      };
      for (const i of rows<InviteCode>("invites"))
        sql
          .prepare("INSERT INTO invites VALUES(?,?,?)")
          .run(i.id, i.code, JSON.stringify(i));
      for (const l of rows<LeadSubmission>("leads"))
        sql
          .prepare("INSERT INTO leads VALUES(?,?,?)")
          .run(l.id, l.createdAt, JSON.stringify(l));
      for (const r of rows<FullReport>("reports")) {
        // Older sessions had no persistent client identity. Never pool historical private reports.
        sql
          .prepare("INSERT INTO reports VALUES(?,?,?,?,?)")
          .run(
            r.id,
            r.ownerSessionId || null,
            r.target.rootDomain.toLowerCase(),
            r.createdAt,
            JSON.stringify(r),
          );
      }
      const config = read("ai-config");
      if (config) {
        delete config.lastError;
        delete config.apiKey;
        sql
          .prepare("INSERT INTO settings VALUES('config',?)")
          .run(JSON.stringify(config));
      }
      sql.exec("INSERT INTO settings VALUES('imported','true')");
    }
    sql.exec(
      "INSERT OR IGNORE INTO prospects(domain,latest,updated) SELECT domain,id,created FROM reports ORDER BY created DESC",
    );
    sql.exec("COMMIT");
    connection = sql;
    return sql;
  } catch (e) {
    sql.close();
    throw e;
  }
}

export function transaction<T>(run: (sql: DatabaseSync) => T): T {
  const sql = db();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const result = run(sql);
    sql.exec("COMMIT");
    return result;
  } catch (e) {
    sql.exec("ROLLBACK");
    throw e;
  }
}

export function setting<T>(name: string): T | undefined {
  const row = db().prepare("SELECT value FROM settings WHERE name=?").get(name);
  return row ? (JSON.parse(String(row.value)) as T) : undefined;
}

export function saveSetting(name: string, value: unknown) {
  db()
    .prepare("INSERT OR REPLACE INTO settings VALUES(?,?)")
    .run(name, JSON.stringify(value));
}

export function closeDb() {
  connection?.close();
  connection = undefined;
}
