// אריזת שחרור: node tools/release/pack.mjs <out-dir> [base-commit]
// 1) ZIP מלא נקי (git archive של HEAD: בלי node_modules, בלי סודות, בלי מסדים)
// 2) ZIP "שינויים בלבד" מעל base-commit: הקבצים ששונו/נוספו + DELETED.txt + APPLY.txt
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const out = path.resolve(process.argv[2] || "release");
const base = process.argv[3];
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "pipe", ...opts });
if (git("status", "--porcelain").trim()) { console.error("יש שינויים שלא נשמרו ב-git. לשמור קומיט לפני אריזה."); process.exit(1); }
const head = git("rev-parse", "--short", "HEAD").trim();
fs.mkdirSync(out, { recursive: true });
const full = path.join(out, `scout-ai-platform-${head}-full.zip`);
sh("git", ["archive", "--format=zip", "--prefix=scout-ai-platform/", "-o", full, "HEAD"]);
console.log("full:", full, fs.statSync(full).size);
if (base) {
  const st = git("diff", "--name-status", "--no-renames", base, "HEAD").trim().split("\n").filter(Boolean).map((l) => l.split("\t"));
  const keep = st.filter(([s]) => s !== "D").map(([, f]) => f);
  const del = st.filter(([s]) => s === "D").map(([, f]) => f);
  const stage = fs.mkdtempSync(path.join(out, "stage-"));
  const root = path.join(stage, "scout-ai-platform-changes");
  fs.mkdirSync(root);
  for (const f of keep) { const d = path.join(root, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, execFileSync("git", ["show", `HEAD:${f}`], { maxBuffer: 1 << 28 })); }
  fs.writeFileSync(path.join(root, "DELETED.txt"), del.join("\n") + (del.length ? "\n" : ""));
  fs.writeFileSync(path.join(root, "APPLY.txt"), [
    `שינויים מעל ${base} עד ${head}.`,
    "1. פותחים את תיקיית הפרויקט שהייתה בקומיט הבסיס (git status נקי).",
    "2. מעתיקים את כל הקבצים מהתיקייה הזו מעל הפרויקט (לא כולל DELETED.txt ו-APPLY.txt).",
    "3. מוחקים את הקבצים שמופיעים ב-DELETED.txt (אם יש).",
    "4. git add -A, git commit, git push.",
    "5. npm run setup && npm run verify (אופציונלי).",
    `קבצים חדשים או ששונו: ${keep.length}. קבצים למחיקה: ${del.length}.`,
  ].join("\n") + "\n");
  const zip = path.join(out, `scout-ai-platform-changes-${base.slice(0, 7)}-to-${head}.zip`);
  if (fs.existsSync(zip)) fs.rmSync(zip);
  sh("zip", ["-qr", zip, "scout-ai-platform-changes"], { cwd: stage });
  fs.rmSync(stage, { recursive: true });
  console.log("delta:", zip, fs.statSync(zip).size, `(${keep.length} קבצים, ${del.length} למחיקה)`);
}
