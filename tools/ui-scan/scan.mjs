// שלב 87: סריקה אוטומטית של חריגות עיצוב בקוד הממשק. רצה בבדיקות השרת (stage87.test.js) מול "תקרה" ששמורה ב-baseline.json:
// המספרים מותר להם רק לרדת. כשמתקנים חריגות, מורידים את התקרה (node tools/ui-scan/scan.mjs --write).
//  • confirm: חלונות "בטוח?" של הדפדפן (המטרה: "ביטול" בהודעה במקומם, ואישור רק לפעולה שאי אפשר להחזיר)
//  • loadingText: "טוען..." כטקסט, במקום Skeleton
//  • unknownBtn: מחלקות btn-* שלא קיימות במערכת (רק btn-primary, btn-small, btn-danger)
//  • untypedButton: <button> בלי type (בתוך טופס הוא שולח את הטופס בטעות)
//  • inlineHex: צבע hex בתוך style={{...}} של קומפוננטה, במקום טוקן
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../../frontend/src");
const ALLOWED_BTN = new Set(["btn-primary", "btn-small", "btn-danger"]);

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.tsx$/.test(e.name)) yield p;
  }
}

export function scan(root = ROOT) {
  const out = { confirm: 0, loadingText: 0, unknownBtn: 0, untypedButton: 0, inlineHex: 0, where: { confirm: [], unknownBtn: [], untypedButton: [] } };
  for (const f of files(root)) {
    const rel = path.relative(root, f);
    const src = fs.readFileSync(f, "utf8");
    const c = (src.match(/window\.confirm\(/g) || []).length;
    out.confirm += c;
    if (c) out.where.confirm.push(`${rel}×${c}`);
    out.loadingText += (src.match(/>\s*טוען(\.\.\.|…)\s*</g) || []).length;
    for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      for (const tok of (m[1] ?? m[2]).split(/\s+/)) if (/^btn-[a-z0-9-]+$/.test(tok) && !ALLOWED_BTN.has(tok)) {
        out.unknownBtn++;
        out.where.unknownBtn.push(`${rel}:${tok}`);
      }
    }
    for (const m of src.matchAll(/<button\b((?:=>|[^>])*)>/g)) {
      if (!/\btype=/.test(m[1]) && !/\{\.\.\./.test(m[1])) {
        out.untypedButton++;
        if (out.where.untypedButton.length < 40) out.where.untypedButton.push(rel);
      }
    }
    for (const m of src.matchAll(/style=\{\{([^}]*)\}\}/g)) out.inlineHex += (m[1].match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = scan();
  const { where, ...counts } = r;
  console.log(JSON.stringify(counts, null, 2));
  if (process.argv.includes("--verbose")) console.log(JSON.stringify(where, null, 2));
  if (process.argv.includes("--write")) fs.writeFileSync(path.join(here, "baseline.json"), JSON.stringify(counts, null, 2) + "\n");
}
