import { AsyncLocalStorage } from "node:async_hooks";
import { db, transaction, setting, digest } from "../db";
import {
  defaultPolicy,
  initialPlan,
  type Provider,
  type Policy,
  type Plan,
} from "./model";
export const plan = () => setting<Plan>("salesPlan") ?? initialPlan;
export const policy = (): Policy => ({
  ...defaultPolicy,
  ...(setting<Partial<Policy>>("researchPolicy") ?? {}),
});
const context = new AsyncLocalStorage<string>();
export const withReport = <T>(id: string, fn: () => Promise<T>) =>
  context.run(id, fn);
const month = () =>
  Date.parse(new Date().toISOString().slice(0, 7) + "-01T00:00:00Z");
export function usage(report?: string) {
  return db()
    .prepare(
      "SELECT provider,status,count(*) calls,round(sum(cost),6) cost,sum(tokens) tokens FROM usage_log WHERE " +
        (report ? "report=?" : "at>=?") +
        " GROUP BY provider,status",
    )
    .all(report || month()) as unknown as {
    provider: Provider;
    status: string;
    calls: number;
    cost: number;
    tokens: number;
  }[];
}
export function reserveCall(provider: Provider, estimate?: number, tokens = 0) {
  const report = context.getStore();
  if (!report) return;
  const p = policy(),
    limits = p[provider],
    cost = estimate ?? limits.rate;
  const result = transaction((sql) => {
    const used = sql
      .prepare(
        "SELECT sum(case when provider=? then 1 else 0 end) n,sum(cost) cost,sum(tokens) tokens FROM usage_log WHERE report=? AND status NOT IN ('cached','limited')",
      )
      .get(provider, report)!;
    const monthly = sql
      .prepare(
        "SELECT count(*) n FROM usage_log WHERE provider=? AND at>=? AND status NOT IN ('cached','limited')",
      )
      .get(provider, month())!;
    const limited =
      Number(used.n) >= limits.scan ||
      Number(monthly.n) >= limits.month ||
      Number(used.tokens) + tokens > p.maxTokens ||
      (p.maxCost > 0 &&
        (Number(used.cost) + cost > p.maxCost ||
          (!cost && provider !== "gemini")));
    const id = sql
      .prepare(
        "INSERT INTO usage_log(report,provider,at,status,cost,tokens) VALUES(?,?,?,?,?,?)",
      )
      .run(
        report,
        provider,
        Date.now(),
        limited ? "limited" : "reserved",
        limited ? 0 : cost,
        limited ? 0 : tokens,
      ).lastInsertRowid;
    return limited ? null : id;
  });
  if (result === null) throw Error("Research allowance reached");
  return (status: string, actual = cost, count = tokens) =>
    db()
      .prepare("UPDATE usage_log SET status=?,cost=?,tokens=? WHERE id=?")
      .run(status, actual, count, result);
}
export async function metered<T>(
  provider: Provider,
  identity: string,
  fn: () => Promise<T>,
): Promise<T> {
  const report = context.getStore();
  if (!report) return fn();
  const key = digest(provider + "|" + identity),
    ttl = policy().hours * 3600000,
    now = Date.now();
  if (ttl) {
    const row = db()
      .prepare("SELECT body FROM source_cache WHERE key=? AND at>?")
      .get(key, now - ttl);
    if (row) {
      db()
        .prepare(
          "INSERT INTO usage_log(report,provider,at,status,cost,tokens) VALUES(?,?,?,'cached',0,0)",
        )
        .run(report, provider, now);
      return JSON.parse(String(row.body)) as T;
    }
  }
  const finish = reserveCall(provider);
  try {
    const value = await fn();
    const body = JSON.stringify(value);
    if (
      ttl &&
      body &&
      body.length < 2000000 &&
      value &&
      (!Array.isArray(value) || value.length)
    ) {
      db()
        .prepare("DELETE FROM source_cache WHERE at<?")
        .run(now - ttl);
      db()
        .prepare("INSERT OR REPLACE INTO source_cache VALUES(?,?,?)")
        .run(key, now, body);
      db().exec(
        "DELETE FROM source_cache WHERE key IN (SELECT key FROM source_cache ORDER BY at DESC LIMIT -1 OFFSET 200)",
      );
    }
    finish?.(Array.isArray(value) && !value.length ? "empty" : "ok");
    return value;
  } catch (e) {
    finish?.("failed");
    throw e;
  }
}
