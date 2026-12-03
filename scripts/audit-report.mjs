#!/usr/bin/env node
// דוח יומן ביקורת: node scripts/audit-report.mjs [ימים=30]   (DB_PATH=קובץ המסד שהורדתם)
import { DatabaseSync } from "node:sqlite";
const file = process.env.DB_PATH;
if (!file) {
  console.error("הגדירו DB_PATH לקובץ המסד (עותק שהורדתם מהגיבויים).");
  process.exit(1);
}
const days = Math.max(1, Math.min(365, Number(process.argv[2]) || 30));
const db = new DatabaseSync(file, { readOnly: true });
const since = new Date(Date.now() - days * 86_400_000).toISOString();
const by = (sql) => db.prepare(sql).all(since);
console.log(`# יומן ביקורת: ${days} הימים האחרונים\n`);
console.log("## לפי פעולה");
for (const r of by("SELECT action, COUNT(*) n FROM audit_log WHERE at >= ? GROUP BY action ORDER BY n DESC LIMIT 25")) console.log(`${String(r.n).padStart(6)}  ${r.action}`);
console.log("\n## לפי משתמש (10 הפעילים)");
for (const r of by("SELECT actor, COUNT(*) n FROM audit_log WHERE at >= ? GROUP BY actor ORDER BY n DESC LIMIT 10")) console.log(`${String(r.n).padStart(6)}  ${r.actor}`);
console.log("\n## אירועי אבטחה");
for (const r of by("SELECT at, actor, action FROM audit_log WHERE at >= ? AND (action LIKE 'auth.%fail%' OR action LIKE '%reuse%' OR action LIKE 'security.%' OR action LIKE 'p92.purge%') ORDER BY at DESC LIMIT 40")) console.log(`${r.at}  ${r.actor}  ${r.action}`);
