// שלב 94: מפת סבבי הדפדפן, נוצרת מהשורה הראשונה בכל סבב. הרצה: npm run rounds:doc  (כותב e2e/ROUNDS.md)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const E2E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../e2e");
const rounds = fs.readdirSync(E2E).filter((f) => /^e2e-round-[a-z]+\.mjs$/.test(f));
const key = (f) => { const s = f.slice(10, -4); return s.length * 100 + [...s].reduce((a, c) => a * 26 + c.charCodeAt(0), 0) % 100; };
rounds.sort((a, b) => a.length - b.length || a.localeCompare(b));
const lines = ["# מפת סבבי הדפדפן", "", "נוצר אוטומטית: `npm run rounds:doc`. כל שורה היא התיאור שבראש הסבב.", "", "| סבב | מה הוא בודק |", "|---|---|"];
for (const f of rounds) {
  const head = fs.readFileSync(path.join(E2E, f), "utf8").split("\n").slice(0, 6).find((l) => l.startsWith("//")) ?? "";
  lines.push(`| \`${f.slice(10, -4)}\` | ${head.replace(/^\/\/\s*/, "").replace(/\|/g, "\\|").slice(0, 200) || "(אין תיאור)"} |`);
}
void key;
lines.push("", "## הרצה", "", "- סבב אחד על שרת חדש: `cd e2e && sh run-fresh.sh e2e-round-bm.mjs` (צריך `node run.mjs build-prod` קודם).", "- סבבי אבטחה ב-91 (`bl`) דורשים `COOKIE_AUTH=1 CSP_NONCE=1`.", "- סבב `am` דורש `FRESH_DB=/tmp/e2e61.db`. סבב `an` דורש `PUBLIC_URL`, `GOOGLE_SITE_VERIFICATION` ו-`BING_SITE_VERIFICATION`.", "- סבב `at` מגיע תמיד לזמן המקסימלי (קוד 124). זה לא כשל.", "- רק הרצה אחת בכל פעם (פורט 5055).", "");
fs.writeFileSync(path.join(E2E, "ROUNDS.md"), lines.join("\n"));
console.log(`נכתבו ${rounds.length} סבבים אל e2e/ROUNDS.md`);
