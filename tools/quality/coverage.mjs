// שלב 94: כיסוי בדיקות לשרת. נכשל מתחת לסף. הרצה: npm run coverage
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIN_LINES = Number(process.env.COVERAGE_MIN || 90);
const r = spawnSync(process.execPath, ["--test", "--experimental-test-coverage", "--test-coverage-include=src/**/*.js"], { cwd: path.join(ROOT, "backend"), encoding: "utf8", maxBuffer: 64 << 20 });
const out = r.stdout + r.stderr;
const all = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/i.exec(out);
if (!all) {
  console.error("לא נמצא סיכום כיסוי בפלט.\n" + out.slice(-800));
  process.exit(2);
}
const [, lines, branches, funcs] = all.map(Number);
console.log(`כיסוי שרת: שורות ${lines}%, ענפים ${branches}%, פונקציות ${funcs}% (סף שורות ${MIN_LINES}%)`);
process.exit(r.status === 0 && lines >= MIN_LINES ? 0 : 1);
