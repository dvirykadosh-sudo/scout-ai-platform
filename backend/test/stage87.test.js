// שלב 87: עיצוב וחוויית משתמש. סריקת חריגות בממשק (רק יורדות), "ביטול" למחיקת מסמך דרך סל המחזור,
// ופונקציות טהורות של הממשק: עמוד בית לפי שעה ויום, טיפים, מצב כהה לפי שעה ובדיקת ניגודיות לערכת השבט.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startEnv } from "./helpers/cal76-env.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fe = (p) => path.join(root, "frontend/src", p);

describe("שלב 87: סריקת חריגות בממשק", () => {
  it("המספרים לא עולים מעל התקרה", async () => {
    const { scan } = await import(path.join(root, "tools/ui-scan/scan.mjs"));
    const base = JSON.parse(fs.readFileSync(path.join(root, "tools/ui-scan/baseline.json"), "utf8"));
    const r = scan();
    for (const k of Object.keys(base)) assert.ok(r[k] <= base[k], `${k}: ${r[k]} > ${base[k]} (${JSON.stringify(r.where[k] ?? [])})`);
    assert.equal(r.unknownBtn, 0, "אין מחלקות כפתור לא מוכרות");
    assert.equal(r.untypedButton, 0, "לכל כפתור יש type");
  });
  it("הסורק מוצא חריגות כשהן קיימות", async () => {
    const { scan } = await import(path.join(root, "tools/ui-scan/scan.mjs"));
    const dir = fs.mkdtempSync(path.join((await import("node:os")).tmpdir(), "ui87-"));
    fs.writeFileSync(path.join(dir, "x.tsx"), `export const X = () => (<div style={{ color: "#ff0000" }}><button className="btn btn-sm" onClick={() => { if (window.confirm("?")) go(); }}>x</button><p>טוען...</p></div>);`);
    const r = scan(dir);
    assert.deepEqual([r.confirm, r.loadingText, r.unknownBtn, r.untypedButton, r.inlineHex], [1, 1, 1, 1, 1]);
  });
  it("מחיקות ברשימות עברו ל\"ביטול\" ולא ל-confirm", () => {
    for (const f of ["components/whatsapp/Templates.tsx", "components/whatsapp/Contacts.tsx", "components/whatsapp/Rules.tsx", "components/WritePage.tsx"]) {
      const src = fs.readFileSync(fe(f), "utf8");
      assert.ok(!/למחוק את.*\?`\)\) return/.test(src.split("const remove")[1]?.slice(0, 300) ?? ""), f);
    }
    assert.ok(fs.readFileSync(fe("components/whatsapp/Templates.tsx"), "utf8").includes("useUndo"));
  });
  it("רכיבי המערכת קיימים ומחוברים", () => {
    const layout = fs.readFileSync(fe("app/layout.tsx"), "utf8");
    assert.ok(layout.includes("system87.css"));
    const css = fs.readFileSync(fe("styles/system87.css"), "utf8");
    for (const t of ["--s87-space-1", "--s87-radius-md", "--s87-text-base", "prefers-reduced-motion"]) assert.ok(css.includes(t), t);
    assert.ok(fs.readFileSync(fe("app/error.tsx"), "utf8").includes("ErrorBox"));
  });
});

describe("שלב 87: פונקציות ממשק", () => {
  it("עמוד הבית לפי שעה ויום", async () => {
    const { nowFor } = await import(fe("lib/s87.ts"));
    const at = (iso) => nowFor(new Date(iso));
    assert.equal(at("2026-12-03T23:30:00").title, "לילה טוב");
    assert.equal(at("2026-12-03T18:00:00").href, "/calendar"); // חמישי
    assert.equal(at("2026-12-05T10:00:00").href, "/quick"); // שבת
    assert.equal(at("2026-12-06T12:00:00").title, "שבוע חדש"); // ראשון
    assert.equal(at("2026-12-08T12:00:00").href, "/new"); // שלישי
  });
  it("טיפ לפי עמוד, מתחלף לפי יום ומדלג על טיפים שנסגרו", async () => {
    const { pickTip, TIPS } = await import(fe("lib/s87.ts"));
    assert.equal(pickTip("/library", 0, []), TIPS["/library"][0]);
    assert.equal(pickTip("/library/12", 1, []), TIPS["/library"][1]);
    assert.equal(pickTip("/library", 0, [TIPS["/library"][0]]), TIPS["/library"][1]);
    assert.equal(pickTip("/admin", 0, []), null);
    assert.equal(pickTip("/write", 0, TIPS["/write"]), null);
  });
  it("מצב כהה לפי שעה", async () => {
    const { lightByHour } = await import(fe("lib/s87.ts"));
    assert.deepEqual([6, 7, 12, 18, 19, 23].map(lightByHour), [false, true, true, true, false, false]);
  });
  it("בדיקת ניגודיות לערכת השבט", async () => {
    const { paletteOk, paletteReport, buildPalette, TRIBE_DEFAULT } = await import(fe("lib/lux/tribe.ts"));
    assert.ok(paletteOk(TRIBE_DEFAULT));
    for (let h = 0; h < 360; h += 30) assert.ok(paletteOk(buildPalette(h, 0.8, null, "t")), `גוון ${h}`);
    const bad = { ...TRIBE_DEFAULT, wb: "#dddddd" };
    assert.ok(!paletteOk(bad));
    assert.equal(paletteReport(bad).find((r) => !r.ok).name, "הדגש על רקע בהיר");
  });
});

describe("שלב 87: ביטול מחיקת מסמך", () => {
  let env;
  before(async () => {
    env = await startEnv();
  });
  after(() => env.close());
  it("המחיקה מחזירה את מספר הפריט בסל, והשחזור מחזיר את המסמך", async () => {
    const u = await env.reg("u87");
    const d = await env.call("POST", "/api/write/docs", u.token, { title: "מסמך לביטול" });
    assert.ok([200, 201].includes(d.status), d.raw);
    const del = await env.call("DELETE", `/api/write/docs/${d.body.id}`, u.token);
    assert.equal(del.status, 200);
    assert.ok(Number.isInteger(del.body.trashId));
    const back = await env.call("POST", `/api/write/trash/${del.body.trashId}/restore`, u.token, {});
    assert.equal(back.status, 200, back.raw);
    const list = await env.call("GET", "/api/write/docs", u.token);
    assert.ok(list.body.some((x) => x.title === "מסמך לביטול"));
  });
  it("מספר בסל של משתמש אחר לא משוחזר", async () => {
    const a = await env.reg("a87");
    const b = await env.reg("b87");
    const d = await env.call("POST", "/api/write/docs", a.token, { title: "של א" });
    const del = await env.call("DELETE", `/api/write/docs/${d.body.id}`, a.token);
    assert.equal((await env.call("POST", `/api/write/trash/${del.body.trashId}/restore`, b.token, {})).status, 404);
  });
});
