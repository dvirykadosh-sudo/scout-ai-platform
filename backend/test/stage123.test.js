import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { openDb } = await import("../src/db.js");
const { AGE_GROUPS, METHOD_NAMES, STAGE_NAMES } = await import("../src/shared/constants.js");
const { parseParts } = await import("../../frontend/src/lib/parts.ts");

describe("שלב 123: מאגר של 100 פעולות", () => {
  it("בדיוק 100 פעולות ובחלוקה לפי סוג", () => {
    assert.equal(LIBRARY.length, 100);
    const c = {};
    for (const a of LIBRARY) c[a.kind] = (c[a.kind] || 0) + 1;
    assert.deepEqual(c, { peak: 12, content: 20, value: 18, intro: 12, summary: 10, social: 14, field: 14 });
    assert.equal(new Set(LIBRARY.map((a) => a.title)).size, 100);
    assert.equal(new Set([...LIBRARY, ...EXTRA].map((a) => a.title)).size, LIBRARY.length + EXTRA.length, "שמות ייחודיים גם בתוספת");
  });

  it("כל פעולה שלמה: 5 שלבים, חלקים ממוספרים, זמנים וציוד", () => {
    for (const a of [...LIBRARY, ...EXTRA]) {
      assert.deepEqual(a.stages.map((s) => s.name), STAGE_NAMES, a.title);
      assert.ok(AGE_GROUPS.includes(a.ageGroup), `${a.title}: שכבה ${a.ageGroup}`);
      assert.ok(a.methods.every((m) => METHOD_NAMES.includes(m.name) && m.minutes > 0), a.title);
      assert.equal(a.durationMin, a.stages.reduce((s, x) => s + x.minutes, 0), a.title);
      assert.ok(a.durationMin >= 15 && a.durationMin <= 100, `${a.title}: ${a.durationMin}`);
      let n = 0;
      for (const s of a.stages) {
        const p = parseParts(s.content);
        assert.ok(p && p.parts.length >= 1, `${a.title}: ${s.name} בלי חלקים`);
        for (const part of p.parts) {
          n += 1;
          assert.equal(part.n, n, `${a.title}: מספור חלקים`);
          assert.ok(part.minutes > 0 && part.body.length >= 20, `${a.title}: חלק ${part.n}`);
        }
      }
      assert.ok(a.safetyNotes.length > 20 && a.equipment.length > 2, a.title);
      assert.ok(!/https?:\/\/|www\./.test(JSON.stringify(a)), `${a.title}: קישור בטקסט`);
    }
  });

  it("ensureLibrary מוסיף פעם אחת, שומר סוג, ומכבד LIBRARY_SEED=0", () => {
    const db = openDb();
    assert.equal(ensureLibrary(db, { LIBRARY_SEED: "0" }), 0);
    const before = db.prepare("SELECT COUNT(*) AS c FROM activities").get().c;
    assert.equal(ensureLibrary(db, {}), LIBRARY.length + EXTRA.length);
    assert.equal(ensureLibrary(db, {}), 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activities").get().c, before + LIBRARY.length + EXTRA.length);
    const row = db.prepare("SELECT kind, is_seed, stages_json, conclusion_note FROM activities WHERE title = 'טיסה ליפן'").get();
    assert.equal(row.kind, "peak");
    assert.equal(row.is_seed, 1);
    assert.match(row.conclusion_note, /מידה ד/);
    assert.match(JSON.parse(row.stages_json)[4].content, /מידה ח/);
  });
});

describe("שלב 123: שני נקודות הכניסה טוענים את הספרייה", () => {
  it("server.js ו-all.js קוראים ל-ensureLibrary", async () => {
    const fs = await import("node:fs");
    for (const f of ["../src/server.js", "../src/all.js"]) {
      assert.match(fs.readFileSync(new URL(f, import.meta.url), "utf8"), /ensureLibrary\(db\)/, f);
    }
  });
});
