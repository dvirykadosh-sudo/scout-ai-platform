// שלב 87: בדיקות צילום (visual regression) לעמודים המרכזיים בארבעה מצבים, בנייד (390x844).
// השעון קבוע (יום רביעי בצהריים), בלי אנימציות ובלי סמן, כדי שאותו קוד ייתן את אותה תמונה.
// כל צילום מושווה לתמונת הבסיס ב-e2e/visual/ ונכשל אם יותר מ-1.5% מהפיקסלים השתנו. תמונת הפרש נשמרת ב-/tmp/visual-diff/.
// עדכון תמונות הבסיס אחרי שינוי עיצוב מכוון: UPDATE=1 sh run-fresh.sh e2e-visual.mjs (ואז לבדוק את התמונות בעין לפני commit).
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-visual.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const B = process.env.BASE_URL || "http://localhost:5055";
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "visual");
const DIFF = "/tmp/visual-diff";
const UPDATE = process.env.UPDATE === "1";
const LIMIT = Number(process.env.VISUAL_LIMIT || 0.015);
fs.mkdirSync(DIR, { recursive: true });
fs.mkdirSync(DIFF, { recursive: true });
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };

const PAGES = [["home", "/"], ["library", "/library"], ["accessibility", "/accessibility"], ["comfort", "/comfort"], ["style-guide", "/style-guide"]];
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox", "--font-render-hinting=none"] });
const cmp = await (await browser.newContext()).newPage();

async function diff(a, b) {
  return cmp.evaluate(async ([a, b]) => {
    const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "data:image/png;base64," + src; });
    const [x, y] = await Promise.all([load(a), load(b)]);
    if (x.width !== y.width || x.height !== y.height) return { ratio: 1, png: null, size: `${x.width}x${x.height} / ${y.width}x${y.height}` };
    const W = x.width, H = x.height;
    const c = new OffscreenCanvas(W, H), g = c.getContext("2d");
    g.drawImage(x, 0, 0); const da = g.getImageData(0, 0, W, H).data;
    g.drawImage(y, 0, 0); const db = g.getImageData(0, 0, W, H);
    let n = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db.data[i]), Math.abs(da[i + 1] - db.data[i + 1]), Math.abs(da[i + 2] - db.data[i + 2]));
      if (d > 40) { n++; db.data[i] = 255; db.data[i + 1] = 0; db.data[i + 2] = 80; } else { db.data[i + 3] = 60; }
    }
    g.putImageData(db, 0, 0);
    const blob = await c.convertToBlob();
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { ratio: n / (W * H), png: btoa(s) };
  }, [a.toString("base64"), b.toString("base64")]);
}

for (const [mode, m] of Object.entries(MODES)) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, reducedMotion: "reduce" });
  await c.addInitScript((mm) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
      localStorage.setItem("scout.lite", "0");
    } catch {}
  }, m);
  const p = await c.newPage();
  await p.clock.setFixedTime(new Date("2026-12-02T12:00:00+02:00"));
  for (const [name, route] of PAGES) {
    await p.goto(B + route);
    await p.locator("main#main").waitFor();
    await p.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(900);
    await p.evaluate(() => window.scrollTo(0, 0));
    const shot = await p.screenshot({ mask: [p.locator("[data-visual-skip], .lux-presence, .status-dot")], maskColor: "#808080" });
    const file = path.join(DIR, `${name}-${mode}.png`);
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, shot);
      ok(true, `בסיס נשמר: ${name} [${mode}]`);
      continue;
    }
    const r = await diff(fs.readFileSync(file), shot);
    if (r.png) fs.writeFileSync(path.join(DIFF, `${name}-${mode}.png`), Buffer.from(r.png, "base64"));
    ok(r.ratio <= LIMIT, `צילום ${name} [${mode}]: ${(r.ratio * 100).toFixed(2)}% שונה${r.size ? " (" + r.size + ")" : ""}`);
  }
  await c.close();
}
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
