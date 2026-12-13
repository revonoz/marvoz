import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";

const file = ".env.local";
const current = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
const defaults = {
  ADMIN_ACCESS_CODE: "DEV-" + randomBytes(16).toString("hex"),
  MARVOZ_SECRET: randomBytes(32).toString("hex"),
};
for (const [name, value] of Object.entries(defaults)) {
  if (!current[name]?.trim()) fs.appendFileSync(file, "\n" + name + "=" + value + "\n", { mode: 0o600 });
}
console.log("Local configuration ready. Access your admin code in .env.local.");
