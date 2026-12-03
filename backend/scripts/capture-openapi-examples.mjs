// יוצר scripts/openapi-examples.json מתשובות אמיתיות של שרת בדיקה (מסד בזיכרון, נתוני דוגמה בלבד).
// הרצה: node backend/scripts/capture-openapi-examples.mjs   ואז: node backend/scripts/gen-openapi.mjs
import fs from "node:fs";
import path from "node:path";
import { startEnv } from "../test/helpers/cal76-env.js";
export const CALLS = [
  { key: "GET /api/health", auth: null },
  { key: "GET /api/ready", auth: null },
  { key: "GET /api/health/data", auth: null },
  { key: "GET /api/activities", url: "/api/activities?limit=2", auth: null, trim: 2 },
  { key: "GET /api/activities/:id", url: "/api/activities/1", auth: null },
  { key: "POST /api/auth/login", url: "/api/auth/login", auth: null, body: { username: "admin", password: "wrong-password" }, label: "סיסמה שגויה" },
  { key: "GET /api/team97/teams", url: "/api/team97/teams", auth: "user" },
  { key: "POST /api/team97/teams", url: "/api/team97/teams", auth: "user", body: { name: "צוות כיתה ח", kind: "grade" } },
  { key: "GET /api/team97/teams", url: "/api/team97/teams", auth: null, label: "בלי התחברות" },
];
// ערכים משתנים (זמן, מזהי הרצה, אסימונים) מוחלפים בערך קבוע כדי שהקובץ יהיה יציב ולא יכיל סוד
const FIXED = { time: "2026-01-01T00:00:00.000Z", boot: "0123456789ab", build: "abc1234", token: "<token>", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" };
const short = (v, depth = 0) => {
  if (typeof v === "string") return v.length > 80 ? v.slice(0, 77) + "..." : v;
  if (Array.isArray(v)) return v.slice(0, 2).map((x) => short(x, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).slice(0, 14).map(([k, x]) => [k, FIXED[k] !== undefined && typeof x === "string" ? FIXED[k] : short(x, depth + 1)]));
  return v;
};
export async function capture() {
  const env = await startEnv();
  try {
    const user = await env.reg("דוגמה");
    const out = [];
    for (const c of CALLS) {
      const tok = c.auth === "user" ? user.token : null;
      const r = await env.call(c.key.split(" ")[0], c.url ?? c.key.split(" ")[1], tok, c.body);
      out.push({ key: c.key, label: c.label ?? null, status: r.status, request: c.body ?? null, response: short(r.body) });
    }
    return out;
  } finally { env.close(); }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const out = await capture();
  fs.writeFileSync(path.join(import.meta.dirname, "openapi-examples.json"), JSON.stringify(out, null, 1) + "\n");
  for (const o of out) console.log(o.status, o.key, o.label ?? "");
  process.exit(0);
}
