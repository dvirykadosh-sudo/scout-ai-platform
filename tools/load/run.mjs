// שלב 99: node tools/load/run.mjs [--users=50,200,500] [--secs=20] [--sse=75] [--soak=0] [--json=out.json]
import fs from "node:fs";
import { boot, scenario, sseFlood, soak } from "./lib.mjs";
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const levels = arg("users", "50,200,500").split(",").map(Number);
const secs = Number(arg("secs", 20));
const think = Number(arg("think", 2000)); // זמן חשיבה ממוצע בין פעולות של מדריך (ms). 150 = עומס רוויה כדי למצוא תקרת תפוקה
const env = await boot({ limits: arg("limits", "off") === "off" ? false : true });
env.addUsers(Math.max(...levels, Number(arg("sse", 75))));
const out = { when: new Date().toISOString(), node: process.version, cpus: (await import("node:os")).cpus().length, levels: [] };
for (const n of levels) {
  const r = await scenario(env, { n, ms: secs * 1000, think });
  out.levels.push(r);
  console.log(`${n} משתמשים: ${r.requests} בקשות, ${r.rps}/ש, p50 ${r.p50}ms, p95 ${r.p95}ms, p99 ${r.p99}ms, כשלים ${r.failed}, RSS ${r.rssMB}MB`);
}
const sseUsers = Number(arg("sse", 75));
if (sseUsers) {
  out.sse = await sseFlood(env, { users: sseUsers });
  console.log("SSE:", JSON.stringify(out.sse));
}
const soakMin = Number(arg("soak", 0));
if (soakMin) {
  out.soak = await soak(env, { minutes: soakMin, think });
  console.log(`soak ${soakMin} דקות: heap ${out.soak.heapFirstHalfMB}→${out.soak.heapSecondHalfMB}MB, RSS סופי ${out.soak.rssMB}MB`);
}
if (arg("json", "")) fs.writeFileSync(arg("json", ""), JSON.stringify(out, null, 1));
env.close();
process.exit(0);
