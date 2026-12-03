// שלב 94: npm run verify. מריץ הכול לפני שליחה, עם סיכום וזמנים. --fast מדלג על ה-build.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fast = process.argv.includes("--fast");
const steps = [
  ["lint", "npm", ["run", "lint", "--silent"]],
  ["lint לקוח (hooks)", "npm", ["run", "lint:client", "--silent"]],
  ["tsc", "npm", ["run", "typecheck", "--silent"]],
  ["סריקת סודות", "node", ["tools/secret-scan/scan.mjs"]],
  ["openapi עדכני", "node", ["backend/scripts/gen-openapi.mjs"]],
  ["בדיקות שרת", "npm", ["test", "--silent"]],
  ...(fast ? [] : [["build", "node", ["run.mjs", "build-prod"]]]),
];
const rows = [];
for (const [name, cmd, args] of steps) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  rows.push([name, r.status === 0, ((Date.now() - t0) / 1000).toFixed(1)]);
  if (r.status !== 0) break;
}
console.log("\n── סיכום ──");
for (const [n, ok, s] of rows) console.log(`${ok ? "עבר " : "נכשל"}  ${n}  (${s}s)`);
const bad = rows.some(([, ok]) => !ok);
console.log(bad ? "\nלא לשלוח. תקנו את הכשל." : "\nהכול ירוק. אפשר לשלוח.");
process.exit(bad ? 1 : 0);
