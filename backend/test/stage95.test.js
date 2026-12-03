// שלב 95: בדיקות ל-SEO: ניתוח head, היררכיית כותרות, JSON-LD, כפילויות, וכתובות ישנות. בלי שרת דפים.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../../tools/quality/quality.mjs";
import { duplicates, headingProblems, pageProblems, parseHead, validateJsonLd } from "../../tools/quality/seo-lib.mjs";

const GOOD = `<!doctype html><html lang="he" dir="rtl"><head><title>מאגר פעולות | מחולל פעולות</title>
<meta name="description" content="תיאור &quot;מלא&quot;"/><meta name="robots" content="index, follow"/>
<link rel="canonical" href="https://x.test/library"/><meta property="og:title" content="מאגר"/><meta property="og:image" content="https://x.test/i.png"/><meta name="twitter:card" content="summary"/>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"שבט","url":"https://x.test"}</script></head>
<body><h1>מאגר</h1><h2>סינון</h2><h3>גיל</h3><a href="/library/1">א</a></body></html>`;

test("parseHead: קורא כותרת, תיאור, canonical, og, JSON-LD וקישורים", () => {
  const p = parseHead(GOOD);
  assert.equal(p.title, "מאגר פעולות | מחולל פעולות");
  assert.equal(p.description, 'תיאור "מלא"');
  assert.equal(p.canonical, "https://x.test/library");
  assert.equal(p.og.image, "https://x.test/i.png");
  assert.equal(p.ld.length, 1);
  assert.deepEqual(p.hrefs, ["/library/1"]);
  assert.deepEqual(pageProblems(p), []);
});

test("pageProblems: מזהה חסרים ו-noindex במפת האתר", () => {
  const bad = parseHead('<html lang="en"><head><title>x</title><meta name="robots" content="noindex"></head><body><h1>a</h1><h1>b</h1></body></html>');
  const out = pageProblems(bad).join(" | ");
  for (const s of ["meta description", "lang=en", "canonical", "noindex", "og:image", "twitter:card", "2 כותרות h1"]) assert.ok(out.includes(s), s);
  assert.ok(pageProblems(bad, { isPublic: false }).every((x) => !x.includes("canonical")), "עמוד לא ציבורי לא נדרש ל-canonical");
});

test("היררכיית כותרות: דילוג ואפס h1", () => {
  assert.deepEqual(headingProblems([{ level: 1, text: "a" }, { level: 2, text: "b" }]), []);
  assert.ok(headingProblems([{ level: 1, text: "a" }, { level: 3, text: "c" }])[0].includes("דילוג"));
  assert.ok(headingProblems([{ level: 2, text: "b" }])[0].includes("0 כותרות h1"));
});

test("JSON-LD: שדות חובה לפי סוג, FAQ ו-Breadcrumb", () => {
  assert.deepEqual(validateJsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "ש", acceptedAnswer: { "@type": "Answer", text: "ת" } }] }), []);
  assert.ok(validateJsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "ש" }] }).length);
  assert.ok(validateJsonLd({ "@type": "LearningResource" }).length >= 3);
  assert.ok(validateJsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ position: 2 }] }).some((x) => x.includes("מיקומים")));
});

test("כפילויות בין עמודים", () => {
  const pages = new Map([["/a", { title: "ש" }], ["/b", { title: "ש" }], ["/c", { title: "ת" }]]);
  assert.deepEqual(duplicates(pages, "title"), [{ value: "ש", urls: ["/a", "/b"] }]);
});

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "page.tsx") out.push(p);
  }
  return out;
};

test("כל עמוד שבמפת האתר מגדיר כותרת ייחודית ותיאור (בדיקה על הקוד)", () => {
  const app = path.join(ROOT, "frontend/src/app");
  const map = fs.readFileSync(path.join(app, "sitemap.ts"), "utf8");
  const routes = [...map.matchAll(/\["(\/[a-z-]*)",\s*[\d.]+,/g)].map((m) => m[1]).filter((r) => r !== "/");
  const titles = new Map();
  const problems = [];
  for (const r of routes) {
    const f = walk(app).find((x) => x.endsWith(path.join(...r.split("/").filter(Boolean), "page.tsx")) && !x.includes("["));
    if (!f) { problems.push(`${r}: אין קובץ page.tsx`); continue; }
    const src = fs.readFileSync(f, "utf8");
    const t = /title:\s*"([^"]+)"/.exec(src)?.[1];
    if (!t) { problems.push(`${r}: אין title`); continue; }
    if (!/description(:\s*["A-Za-z]|,)/.test(src)) problems.push(`${r}: אין description`);
    if (!titles.has(t)) titles.set(t, []);
    titles.get(t).push(r);
  }
  for (const [t, v] of titles) if (v.length > 1) problems.push(`title כפול "${t}": ${v.join(", ")}`);
  assert.ok(routes.length > 25, "מפת האתר נקראה");
  assert.deepEqual(problems, []);
});

test("כתובות ישנות מופנות ב-301 (next.config)", () => {
  const src = fs.readFileSync(path.join(ROOT, "frontend/next.config.mjs"), "utf8");
  for (const s of ["/activity/:id", "/faq", "/index.html"]) assert.ok(src.includes(s), s);
  assert.equal((src.match(/permanent: true/g) || []).length >= 5, true);
});

test("עמוד עזרה מכיל FAQPage ועמודי נושא מוגנים מתוכן דליל", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "frontend/src/app/(site)/help/page.tsx"), "utf8"), /FAQPage/);
  const t = fs.readFileSync(path.join(ROOT, "frontend/src/lib/topics95.ts"), "utf8");
  assert.match(t, /MIN_ITEMS = 3/);
  assert.match(fs.readFileSync(path.join(ROOT, "frontend/src/app/sitemap.ts"), "utf8"), /MIN_ITEMS/);
});
