// שלב 94: מדדי איכות שרצים בלי תלויות: שכבות, קוד מת, נתיבים בלי בדיקה, וחוב טכני.
// שימוש: node tools/quality/quality.mjs [debt|layers|dead|gaps|baseline]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const walk = (dir, exts, out = []) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (["node_modules", ".next", "out"].includes(e.name)) continue;
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(rel, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(rel);
  }
  return out;
};
export const backendSrc = () => walk("backend/src", [".js"]);
export const backendTests = () => walk("backend/test", [".js"]);
export const frontendSrc = () => walk("frontend/src", [".ts", ".tsx"]);
const BASELINE_FILE = path.join(ROOT, "tools/quality/baseline.json");
export const baseline = () => JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8"));

const importsOf = (src) => [...src.matchAll(/(?:import\s[^"']*?from\s*|import\s*\(\s*|import\s+)["']([^"']+)["']/g)].map((m) => m[1]);

/**
 * שכבות בשרת: קבצי שירות ונתונים (כל מה שאינו routes-*, app, all, server) לא מייבאים נתיבים ולא את app.
 * בלקוח: lib לא מייבא רכיבים, והלקוח לא מייבא מהשרת.
 */
export function layerViolations() {
  const out = [];
  const top = new Set(["app.js", "all.js", "server.js"]);
  for (const f of backendSrc()) {
    const b = path.posix.basename(f);
    if (b.startsWith("routes-") || top.has(b)) continue;
    for (const i of importsOf(rd(f))) if (/\/routes-|\/app\.js$|\/all\.js$/.test(i)) out.push(`${f} ← ${i}`);
  }
  for (const f of frontendSrc()) {
    const src = rd(f);
    for (const i of importsOf(src)) {
      if (/backend\//.test(i)) out.push(`${f} ← ${i} (לקוח מייבא שרת)`);
      if (f.startsWith("frontend/src/lib/") && /(^|\/)components\//.test(i)) out.push(`${f} ← ${i} (lib מייבא רכיב)`);
    }
  }
  return out.sort();
}

/** ייצואים שאף קובץ אחר לא מזכיר: מועמדים לקוד מת */
export function deadExports() {
  const files = [...backendSrc().map((f) => [f, "backend"]), ...frontendSrc().map((f) => [f, "frontend"])];
  const texts = new Map(files.map(([f]) => [f, rd(f)]));
  const corpus = [...texts.entries(), ...backendTests().map((f) => [f, rd(f)]), ...walk("backend/scripts", [".mjs"]).map((f) => [f, rd(f)]), ...walk("e2e", [".mjs"]).map((f) => [f, rd(f)])];
  const dead = [];
  for (const [f] of files) {
    const src = texts.get(f);
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|function\*?|class|let)\s+([A-Za-z0-9_$]+)/gm)) {
      const name = m[1];
      const re = new RegExp(`(?<![A-Za-z0-9_$])${name.replace(/\$/g, "\\$")}(?![A-Za-z0-9_$])`);
      const used = corpus.some(([g, t]) => g !== f && re.test(t));
      const usedHere = (src.match(new RegExp(`(?<![A-Za-z0-9_$])${name.replace(/\$/g, "\\$")}(?![A-Za-z0-9_$])`, "g")) || []).length > 1;
      if (!used && !usedHere) dead.push(`${f}:${name}`);
    }
  }
  return dead.sort();
}

/** נתיבי API רשומים שאף בדיקת שרת לא מזכירה (לפי הקידומת הסטטית של הנתיב) */
export async function untestedRoutes() {
  const spec = JSON.parse(rd("docs/openapi.json"));
  const tests = backendTests().map(rd).join("\n") + "\n" + walk("e2e", [".mjs"]).map(rd).join("\n");
  const gaps = [];
  for (const p of Object.keys(spec.paths)) {
    const stat = p.split("{")[0].replace(/\/$/, "");
    if (!stat || stat === "/api") continue;
    if (!tests.includes(stat)) gaps.push(p);
  }
  return gaps.sort();
}

export function debt() {
  const sizes = [...backendSrc(), ...frontendSrc()].map((f) => [f, rd(f).split("\n").length]).sort((a, b) => b[1] - a[1]);
  return { largestFile: sizes[0], filesOver900: sizes.filter(([, n]) => n > 900).map(([f, n]) => `${f} ${n}`), totalLines: sizes.reduce((s, [, n]) => s + n, 0), backendTestFiles: backendTests().length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] || "debt";
  if (cmd === "layers") console.log(layerViolations().join("\n") || "אין הפרות");
  else if (cmd === "dead") console.log(deadExports().join("\n"));
  else if (cmd === "gaps") console.log((await untestedRoutes()).join("\n"));
  else if (cmd === "baseline") {
    const b = { layers: layerViolations(), dead: deadExports().length, gaps: (await untestedRoutes()).length };
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(b, null, 1) + "\n");
    console.log(`נכתב: ${b.layers.length} הפרות שכבות, ${b.dead} ייצואים לא בשימוש, ${b.gaps} נתיבים בלי בדיקה`);
  } else console.log(JSON.stringify(debt(), null, 1));
}
