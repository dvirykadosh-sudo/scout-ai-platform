// שלב 89: משקל JavaScript ראשוני לכל עמוד. טוען כל עמוד בדפדפן נקי (בלי מטמון), מחכה שהרשת תירגע,
// וסוכם את גודל כל קובצי ה-JS שנטענו (לא דחוס, כמו בשלב 72, וגם דחוס כפי שעבר ברשת), יחד עם LCP ו-CLS.
// שימוש, מתיקיית e2e: sh run-fresh.sh js-weight.mjs   (LABEL=before|after → /tmp/js-weight-<label>.json)
// BUDGET_KB=600 → נכשל אם החציון (לא דחוס) מעל התקציב.
import fs from "node:fs";
import { chromium } from "playwright-core";

const B = process.env.BASE_URL || "http://localhost:5055";
const LABEL = process.env.LABEL || "run";
const ROUTES = (process.env.ROUTES || "/,/library,/new,/calendar,/write,/assistant,/team,/tools,/help,/accessibility,/comfort,/login,/quick,/methods,/stories,/install,/whats-new,/library/1,/insights,/style-guide").split(",");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const rows = [];
for (const r of ROUTES) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "he-IL", serviceWorkers: "block" });
  await c.addInitScript(() => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
    } catch {}
  });
  const p = await c.newPage();
  const cdp = await c.newCDPSession(p);
  await cdp.send("Network.enable");
  const enc = new Map();
  cdp.on("Network.loadingFinished", (e) => enc.set(e.requestId, e.encodedDataLength));
  const scripts = new Map();
  cdp.on("Network.responseReceived", (e) => {
    if (e.type === "Script") scripts.set(e.requestId, e.response.url);
  });
  await p.goto(B + r, { waitUntil: "load" });
  const initial = new Set(scripts.keys()); // מה שנטען עד אירוע load (בלי prefetch של עמודים אחרים שמגיע אחר כך)
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.waitForTimeout(800);
  let raw = 0;
  let wire = 0;
  let later = 0;
  const files = [];
  for (const [id, url] of scripts) {
    if (!initial.has(id)) {
      try {
        const b = await cdp.send("Network.getResponseBody", { requestId: id });
        later += b.base64Encoded ? Buffer.from(b.body, "base64").length : Buffer.byteLength(b.body);
      } catch {
        /* ignore */
      }
      continue;
    }
    try {
      const b = await cdp.send("Network.getResponseBody", { requestId: id });
      const n = b.base64Encoded ? Buffer.from(b.body, "base64").length : Buffer.byteLength(b.body);
      raw += n;
      files.push([url.replace(B, ""), n]);
    } catch {
      /* נטען מהמטמון */
    }
    wire += enc.get(id) ?? 0;
  }
  const vitals = await p.evaluate(
    () =>
      new Promise((ok) => {
        let lcp = 0;
        let cls = 0;
        new PerformanceObserver((l) => l.getEntries().forEach((e) => (lcp = e.startTime))).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (cls += e.value))).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => ok({ lcp: Math.round(lcp), cls: +cls.toFixed(3) }), 300);
      }),
  );
  rows.push({ route: r, kb: Math.round(raw / 1024), wireKb: Math.round(wire / 1024), laterKb: Math.round(later / 1024), files: files.length, ...vitals, top: files.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([u, n]) => `${Math.round(n / 1024)}KB ${u.slice(0, 90)}`) });
  await c.close();
}
await browser.close();
const med = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const out = { label: LABEL, at: new Date().toISOString(), medianKb: med(rows.map((r) => r.kb)), medianWireKb: med(rows.map((r) => r.wireKb)), medianLcp: med(rows.map((r) => r.lcp)), maxCls: Math.max(...rows.map((r) => r.cls)), rows };
fs.writeFileSync(`/tmp/js-weight-${LABEL}.json`, JSON.stringify(out, null, 1));
for (const r of rows) console.log(`${String(r.kb).padStart(5)}KB (${String(r.wireKb).padStart(4)}KB ברשת, +${r.laterKb}KB אחר כך) LCP ${String(r.lcp).padStart(5)} CLS ${r.cls}  ${r.route}`);
console.log(`חציון: ${out.medianKb}KB לא דחוס, ${out.medianWireKb}KB ברשת, LCP ${out.medianLcp}ms, CLS מקסימלי ${out.maxCls}`);
const budget = Number(process.env.BUDGET_KB || 0);
if (budget && out.medianKb > budget) {
  console.log(`FAIL חציון ${out.medianKb}KB מעל התקציב ${budget}KB`);
  process.exit(1);
}
console.log("ALL OK");
