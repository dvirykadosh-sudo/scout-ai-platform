// שלב 151: לוגו נשר חדש (v2) והטמעתו בכל הנכסים, ודוח אבטחה שנכתב מחדש בארבעה חלקים.
// כאן בודקים שהקבצים קיימים בגודל ובפורמט הנכונים, שכל ההפניות בקוד עברו ל-v2 (שמות עם גרסה נשמרים בדפדפן שנה),
// שגרסת ה-service worker עלתה (אייקונים בלי גרסה בשם), ושהדוח לא מכיל מספרים שלא נמדדו.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const png = (p) => {
  const b = fs.readFileSync(path.join(ROOT, p));
  assert.equal(b.subarray(1, 4).toString(), "PNG", `${p} אינו PNG`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], color: b[25], interlace: b[28], size: b.length };
};
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (["node_modules", ".next", ".git"].includes(e.name)) continue;
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.(tsx?|js|mjs)$/.test(e.name)) out.push(rel);
  }
  return out;
};

describe("שלב 151: לוגו v2", () => {
  it("קובץ המקור הוא PNG שקוף (RGBA, 8 סיביות, בלי שזירה) בגודל 1024 על 1024, וקל מספיק לייצוא Word", () => {
    const p = png("backend/src/assets/logo-maoz.png");
    assert.deepEqual([p.w, p.h, p.depth, p.color, p.interlace], [1024, 1024, 8, 6, 0]);
    assert.ok(p.size < 400_000, `הלוגו שוקל ${p.size}`);
  });

  it("גרסאות WebP של 320 ו-640 קיימות, בתוך תקציב הגודל, והן באמת WebP", () => {
    for (const [f, max] of [["logo-maoz-320.v2.webp", 40_000], ["logo-maoz-640.v2.webp", 80_000]]) {
      const b = fs.readFileSync(path.join(ROOT, "frontend/public", f));
      assert.equal(b.subarray(0, 4).toString(), "RIFF");
      assert.equal(b.subarray(8, 12).toString(), "WEBP");
      assert.ok(b.length < max, `${f} שוקל ${b.length}`);
    }
  });

  it("אייקוני PWA, apple-touch והתוסף בגדלים הנכונים", () => {
    const want = { "frontend/public/icon-192.png": 192, "frontend/public/icon-384.png": 384, "frontend/public/icon-512.png": 512, "frontend/public/icon-192.v2.png": 192, "frontend/public/icon-384.v2.png": 384, "frontend/public/icon-512.v2.png": 512, "frontend/public/icon-maskable-512.png": 512, "frontend/public/apple-touch-icon.png": 180, "extension/icons/16.png": 16, "extension/icons/32.png": 32, "extension/icons/48.png": 48, "extension/icons/128.png": 128 };
    for (const [f, n] of Object.entries(want)) {
      const p = png(f);
      assert.deepEqual([p.w, p.h], [n, n], f);
    }
  });

  it("אייקון הלשונית הוא SVG של הנשר החדש (צבעי הסמל), קטן, ובלי תמונה חיצונית או סקריפט", () => {
    const svg = read("frontend/src/app/icon.svg");
    assert.match(svg, /^<svg[^>]+viewBox="0 0 1024 1024"/);
    for (const c of ["#0F172A", "#1D4ED8", "#F59E0B"]) assert.ok(svg.includes(c), c);
    assert.ok(svg.length < 12_000, `${svg.length}`);
    assert.doesNotMatch(svg, /<script|<image|href=/i);
  });

  it("אף הפניה בקוד לא נשארה על v1, ו-next.config נותן מטמון שנתי ל-v2", () => {
    for (const f of [...walk("frontend/src"), "frontend/public/sw.js", "frontend/next.config.mjs"]) {
      assert.doesNotMatch(read(f), /logo-maoz-(320|640)\.v1/, f);
    }
    const nc = read("frontend/next.config.mjs");
    assert.match(nc, /source: "\/logo-maoz-320\.v2\.webp"/);
    assert.match(nc, /source: "\/logo-maoz-640\.v2\.webp"/);
    assert.match(read("frontend/src/app/layout.tsx"), /logo-maoz-640\.v2\.webp/);
    assert.match(read("frontend/src/components/Chrome.tsx"), /DEFAULT_LOGO = "\/logo-maoz-320\.v2\.webp"/);
  });

  it("גרסת ה-service worker עלתה, כדי שאייקונים בלי גרסה בשם יתרעננו, ו-v2 נשמר מראש", () => {
    const sw = read("frontend/public/sw.js");
    assert.match(sw, /const VERSION = "v5";/);
    assert.match(sw, /logo-maoz-320\.v2\.webp/);
  });

  it("אייקוני האפליקציה מוגשים בשם עם גרסה (v2) ומטמון שנתי: מטמון הקצה של Render שמר את הישנים שבוע (נמצא באתר החי)", () => {
    const man = read("frontend/public/manifest.webmanifest");
    assert.doesNotMatch(man, /\/icon-(192|384|512)\.png/);
    for (const n of [192, 384, 512]) assert.match(man, new RegExp(`/icon-${n}\\.v2\\.png`));
    assert.doesNotMatch(read("frontend/src/app/layout.tsx"), /"\/icon-192\.png"/);
    assert.doesNotMatch(read("frontend/public/sw.js"), /\/icon-(192|512)\.png/);
    const nc = read("frontend/next.config.mjs");
    for (const n of [192, 384, 512]) assert.match(nc, new RegExp(`source: "/icon-${n}\\.v2\\.png", headers: year`));
    const a = fs.readFileSync(path.join(ROOT, "frontend/public/icon-192.png")), b = fs.readFileSync(path.join(ROOT, "frontend/public/icon-192.v2.png"));
    assert.ok(a.equals(b), "העותק עם הגרסה זהה לקובץ הקיים");
  });

  it("מחולל הלוגו נשמר בריפו (tools/logo), כך שאפשר לשחזר ולשנות את הסמל", () => {
    assert.ok(fs.existsSync(path.join(ROOT, "tools/logo/gen.py")));
    assert.match(read("tools/logo/logo-maoz.v2.svg"), /aria-label="סמל שבט מעוז/);
  });
});

describe("שלב 151: דוח האבטחה", () => {
  const doc = read("SECURITY-AUDIT.md");
  it("ארבעה חלקים ברורים (א עד ד), ובלי מספרים שלא נמדדו", () => {
    for (const h of ["## א. מה נבדק", "## ב. מה שונה והוקשח", "## ג. מה עדיין נשאר חשוף", "## ד. מה אי אפשר לבדוק"]) assert.ok(doc.includes(h), h);
    assert.doesNotMatch(doc, /2,6xx|__\w+__|TODO/);
  });

  it("הטענות על הקוד נכונות: bcrypt, נעילה של 5 כשלונות ל-15 דקות, CSRF בעוגייה, ו-2FA לאדמין לא חובה", () => {
    const auth = read("backend/src/auth.js");
    assert.match(auth, /import bcrypt from "bcryptjs"/);
    assert.match(auth, /const MAX_FAILS = 5;/);
    assert.match(auth, /const LOCK_MINUTES = 15;/);
    assert.match(read("backend/src/routes-sec91.js"), /x-csrf-token/);
    assert.match(read("backend/src/routes-accounts.js"), /חשבון אדמין בלי אימות דו-שלבי מקבל תזכורת/);
    assert.match(doc, /אימות דו-שלבי לאדמין אינו חובה/);
    assert.match(doc, /הנעילה אחרי ניחושים קבועה, לא מדורגת/);
  });
});
