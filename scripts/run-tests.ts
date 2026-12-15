import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), "marvoz-test-"));
  Object.assign(process.env, {
    MARVOZ_DATA_DIR: tmp,
    MARVOZ_WORKER: "off",
    ADMIN_ACCESS_CODE: randomBytes(24).toString("hex"),
    CLIENT_ACCESS_CODE: randomBytes(20).toString("hex"),
    MARVOZ_SECRET: randomBytes(32).toString("hex"),
    GEMINI_API_KEY: "",
    FIRECRAWL_API_KEY: "",
    EXA_API_KEY: "",
    SERPAPI_API_KEY: "",
    BRAVE_SEARCH_API_KEY: "",
    GEMINI_MODEL: "",
    LEAD_WEBHOOK_URL: "",
  });
  writeFileSync(
    join(tmp, "leads.json"),
    JSON.stringify({ leads: [{ id: "legacy", createdAt: "2020-01-01", name: "Imported" }] }),
  );
  writeFileSync(join(tmp, "reports.json"), JSON.stringify({ reports: [] }));
  const { closeDb } = await import("../src/lib/db");
  try {
    await (await import("./test-core")).main();
    if (process.argv.includes("--production")) await (await import("./test-app")).testApp();
  } finally {
    closeDb();
    rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
