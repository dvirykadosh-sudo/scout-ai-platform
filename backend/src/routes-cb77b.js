// שלב 77 (חלק ב): קניות ותקציב מהיומן, רשימת אריזה ורשימות שמורות, ערכות עם בדיקת שלמות, תחליפים,
// דוח שימוש, ובדיקת שטח עם סנכרון אידמפוטנטי (עובד בלי קליטה ומתעדכן אחר כך).
import { z } from "zod";
import { nowIso } from "./db.js";
import { israelToday } from "./organizer.js";
import { addDays, daysBetween, isDate } from "./cal76-core.js";
import { LIMITS, aggregateNeeds, availability, budgetOf, itemPerms, itemState, needsOf, planCount, shoppingList, substitutesFor } from "./cb77-core.js";
import { parseGear } from "./resources.js";
import { CbError, checkLow, logEvent, needItem, openQty, roleOf, tx, updateItem, visibleItems } from "./cb77-db.js";

const dateStr = z.string().refine(isDate, "תאריך לא תקין");
const text = (n) => z.string().trim().max(n);
const groupSizeQ = z.coerce.number().int().min(1).max(300).default(20);
const SCOPES = ["tribe", "mine"];

const kitBody = z
  .object({
    scope: z.enum(SCOPES),
    name: z.string().trim().min(2, "שם הערכה קצר מדי").max(60),
    note: text(200).optional(),
    lines: z.array(z.object({ itemId: z.number().int().min(1), qty: z.number().int().min(1).max(LIMITS.qty) }).strict()).min(1, "הוסיפו לערכה לפחות פריט אחד").max(60),
  })
  .strict();
const checklistItem = z.object({ id: z.string().trim().min(1).max(24), text: z.string().trim().min(1).max(120), qty: z.number().int().min(1).max(LIMITS.qty).optional(), done: z.boolean().optional(), note: text(120).optional() }).strict();
const checklistBody = z.object({ name: z.string().trim().min(2, "שם הרשימה קצר מדי").max(60), from: dateStr.nullable().optional(), to: dateStr.nullable().optional(), items: z.array(checklistItem).max(150) }).strict();
const checklistPatch = z.object({ name: checklistBody.shape.name.optional(), items: z.array(checklistItem).max(150).optional() }).strict();
const fieldBody = z
  .object({
    batchId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "מזהה אצווה לא תקין"),
    counts: z.array(z.object({ itemId: z.number().int().min(1), counted: z.number().int().min(0).max(LIMITS.qty), baseRev: z.number().int().min(1), force: z.boolean().optional() }).strict()).min(1).max(300),
  })
  .strict();

const MAX_RANGE_DAYS = 400;

export function registerCupboardRoutesB(app, { db, limiter, fail, requireUser }) {
  const lim = limiter(60_000, 240);
  const writeLim = limiter(60_000, 90);
  const noStore = (res) => res.set("Cache-Control", "no-store");
  const pid = (req) => {
    const n = Number(req.params.id);
    if (!Number.isInteger(n) || n < 1) throw new CbError(404, "NOT_FOUND", "לא נמצא");
    return n;
  };
  const h = (fn) => (req, res, next) => {
    try {
      return fn(req, res, next);
    } catch (e) {
      if (e instanceof CbError) return res.status(e.status).json(fail(e.code, e.message));
      throw e;
    }
  };
  const minePrices = (uid) => {
    try {
      return JSON.parse(db.prepare("SELECT prices_json FROM user_prices WHERE user_id = ?").get(uid)?.prices_json || "{}");
    } catch {
      return {};
    }
  };
  /** טווח תאריכים מהשאילתה. ברירת מחדל: היום ושישה ימים קדימה. */
  const range = (req, defTo) => {
    const today = israelToday();
    const from = req.query.from === undefined ? today : String(req.query.from);
    const to = req.query.to === undefined ? defTo(from) : String(req.query.to);
    if (!isDate(from) || !isDate(to) || to < from || daysBetween(from, to) > MAX_RANGE_DAYS) throw new CbError(400, "VALIDATION", "בחרו טווח תאריכים תקין (עד שנה)");
    return { from, to, today };
  };
  const eventsOf = (uid, from, to) =>
    db
      .prepare(
        `SELECT s.id, s.date, s.time, COALESCE(a.title, s.title, 'פעולה') AS title, a.equipment AS equipment FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id
          WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT 400`,
      )
      .all(uid, from, to);
  const poolOf = (items) => new Map(items.map((i) => [i.id, availability(i, i.open_qty ?? 0)]));

  // ── קניות: מה צריך לפעולות המתוכננות מול מה שפנוי בארון ──
  app.get("/api/cupboard/shopping", requireUser(), lim, h((req, res) => {
    const { from, to } = range(req, (f) => addDays(f, 6));
    const size = groupSizeQ.parse(req.query.groupSize);
    const events = eventsOf(req.user.id, from, to);
    const items = visibleItems(db, req.user, {});
    const mine = minePrices(req.user.id);
    const needs = aggregateNeeds(events.map((e) => ({ title: e.title, needs: needsOf(e.equipment, size, mine) })));
    const list = shoppingList(needs, items, poolOf(items));
    noStore(res).json({ from, to, groupSize: size, events: events.length, withEquipment: events.filter((e) => e.equipment).length, ...list, note: "אומדן. הכמויות לפי גודל הקבוצה שהוזן, והמחירים מרשימת המחירים השמורה שלכם או מברירות המחדל." });
  }));

  // ── תקציב: עלות מוערכת לפעולה ולחודש, ממחירים שמורים ──
  app.get("/api/cupboard/budget", requireUser(), lim, h((req, res) => {
    const { from, to } = range(req, (f) => addDays(f, 89));
    const size = groupSizeQ.parse(req.query.groupSize);
    const b = budgetOf(eventsOf(req.user.id, from, to), size, minePrices(req.user.id));
    noStore(res).json({ from, to, ...b, note: "אומדן גס. פעולות בלי רשימת ציוד נספרות כ-0." });
  }));

  // ── רשימת אריזה לטיול או מחנה: מהפעולות בטווח, ומערכות שנבחרו ──
  const kitLines = (kitIds, user, role) => {
    const out = [];
    for (const kid of kitIds.slice(0, 10)) {
      const k = db.prepare("SELECT * FROM cb_kits WHERE id = ? AND (scope = 'tribe' OR owner_id = ?)").get(kid, user.id);
      if (!k) continue;
      for (const l of db.prepare("SELECT ki.qty, i.id, i.name, i.location, i.qty AS total, i.qty_damaged, i.scope, i.owner_id FROM cb_kit_items ki JOIN cb_items i ON i.id = ki.item_id WHERE ki.kit_id = ?").all(kid)) {
        if (!itemPerms(role, l, user.id).view) continue;
        out.push({ text: l.name, qty: l.qty, activities: [`ערכה: ${k.name}`], inStock: true, location: l.location || "", source: "kit" });
      }
    }
    return out;
  };
  app.get("/api/cupboard/packing", requireUser(), lim, h((req, res) => {
    const { from, to } = range(req, (f) => addDays(f, 2));
    const size = groupSizeQ.parse(req.query.groupSize);
    const kits = String(req.query.kits ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const role = roleOf(db, req.user);
    const events = eventsOf(req.user.id, from, to);
    const items = visibleItems(db, req.user, {});
    const mine = minePrices(req.user.id);
    const needs = aggregateNeeds(events.map((e) => ({ title: e.title, needs: needsOf(e.equipment, size, mine) })));
    const sl = shoppingList(needs, items, poolOf(items));
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines = sl.lines.map((l) => ({ text: l.text, qty: l.qty, activities: l.activities, inStock: l.toBuy === 0, short: l.toBuy, location: byId.get(l.itemIds[0])?.location || "", source: "activity" }));
    noStore(res).json({ from, to, groupSize: size, events: events.length, lines: [...lines, ...kitLines(kits, req.user, role)] });
  }));

  const checklistDto = (r) => {
    const items = JSON.parse(r.items_json || "[]");
    return { id: r.id, name: r.name, from: r.date_from, to: r.date_to, items, done: items.filter((i) => i.done).length, total: items.length, updatedAt: r.updated_at };
  };
  app.get("/api/cupboard/checklists", requireUser(), lim, h((req, res) => {
    noStore(res).json({ checklists: db.prepare("SELECT * FROM cb_checklists WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50").all(req.user.id).map(checklistDto) });
  }));
  app.post("/api/cupboard/checklists", requireUser(), writeLim, h((req, res) => {
    const v = checklistBody.parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS n FROM cb_checklists WHERE user_id = ?").get(req.user.id).n >= 30) throw new CbError(409, "LIMIT", "אפשר לשמור עד 30 רשימות. מחקו רשימה ישנה");
    const now = nowIso();
    const info = db.prepare("INSERT INTO cb_checklists (user_id, name, date_from, date_to, items_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(req.user.id, v.name, v.from ?? null, v.to ?? null, JSON.stringify(v.items), now, now);
    res.status(201);
    noStore(res).json(checklistDto(db.prepare("SELECT * FROM cb_checklists WHERE id = ?").get(Number(info.lastInsertRowid))));
  }));
  app.put("/api/cupboard/checklists/:id", requireUser(), writeLim, h((req, res) => {
    const v = checklistPatch.parse(req.body ?? {});
    const id = pid(req);
    const row = db.prepare("SELECT * FROM cb_checklists WHERE id = ? AND user_id = ?").get(id, req.user.id);
    if (!row) throw new CbError(404, "NOT_FOUND", "הרשימה לא נמצאה");
    db.prepare("UPDATE cb_checklists SET name = ?, items_json = ?, updated_at = ? WHERE id = ?").run(v.name ?? row.name, v.items ? JSON.stringify(v.items) : row.items_json, nowIso(), id);
    noStore(res).json(checklistDto(db.prepare("SELECT * FROM cb_checklists WHERE id = ?").get(id)));
  }));
  app.delete("/api/cupboard/checklists/:id", requireUser(), writeLim, h((req, res) => {
    const info = db.prepare("DELETE FROM cb_checklists WHERE id = ? AND user_id = ?").run(pid(req), req.user.id);
    if (!info.changes) throw new CbError(404, "NOT_FOUND", "הרשימה לא נמצאה");
    noStore(res).json({ ok: true });
  }));

  // ── ערכות ──
  const kitView = (k, items, today) => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines = db.prepare("SELECT item_id AS itemId, qty FROM cb_kit_items WHERE kit_id = ? ORDER BY rowid").all(k.id).map((l) => {
      const it = byId.get(l.itemId);
      if (!it) return { itemId: l.itemId, name: "פריט שאינו זמין לכם", need: l.qty, available: 0, short: l.qty, expiry: null, ok: false, missing: true };
      const st = itemState(it, it.open_qty ?? 0, today);
      return { itemId: l.itemId, name: it.name, need: l.qty, available: st.available, short: Math.max(0, l.qty - st.available), expiry: st.expiry, location: it.location || "", ok: st.available >= l.qty && st.expiry !== "expired" };
    });
    return { lines, complete: lines.length > 0 && lines.every((l) => l.ok) };
  };
  const kitDto = (k, items, role, userId, today) => ({
    id: k.id,
    scope: k.scope,
    name: k.name,
    note: k.note || "",
    lastCheckedAt: k.last_checked_at || null,
    lastCheckedBy: k.last_checked_by || "",
    lastOk: k.last_ok === null || k.last_ok === undefined ? null : k.last_ok === 1,
    can: { edit: k.scope === "tribe" ? role === "editor" : k.owner_id === userId },
    ...kitView(k, items, today),
  });
  app.get("/api/cupboard/kits", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const today = israelToday();
    const items = visibleItems(db, req.user, {});
    const kits = db.prepare("SELECT * FROM cb_kits WHERE scope = 'tribe' OR owner_id = ? ORDER BY scope DESC, name COLLATE NOCASE LIMIT 100").all(req.user.id);
    noStore(res).json({ kits: kits.map((k) => kitDto(k, items, role, req.user.id, today)) });
  }));
  const checkKitItems = (v, user, role) => {
    const seen = new Set();
    for (const l of v.lines) {
      if (seen.has(l.itemId)) throw new CbError(400, "VALIDATION", "אותו פריט מופיע בערכה פעמיים");
      seen.add(l.itemId);
      const it = needItem(db, user, l.itemId, role);
      if (v.scope === "tribe" && it.scope !== "tribe") throw new CbError(400, "VALIDATION", `"${it.name}" הוא פריט אישי ולא יכול להיות בערכה של השבט`);
    }
  };
  const saveLines = (kitId, lines) => {
    db.prepare("DELETE FROM cb_kit_items WHERE kit_id = ?").run(kitId);
    for (const l of lines) db.prepare("INSERT INTO cb_kit_items (kit_id, item_id, qty) VALUES (?,?,?)").run(kitId, l.itemId, l.qty);
  };
  app.post("/api/cupboard/kits", requireUser(), writeLim, h((req, res) => {
    const v = kitBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    if (v.scope === "tribe" && role !== "editor") throw new CbError(403, "FORBIDDEN_ROLE", "רק עורכי הארון יכולים ליצור ערכות לשבט");
    checkKitItems(v, req.user, role);
    if (db.prepare("SELECT COUNT(*) AS n FROM cb_kits WHERE scope = ? AND COALESCE(owner_id, 0) = ?").get(v.scope, v.scope === "mine" ? req.user.id : 0).n >= 60) throw new CbError(409, "LIMIT", "הגעתם למספר הערכות המרבי");
    const id = tx(db, () => {
      const info = db.prepare("INSERT INTO cb_kits (scope, owner_id, name, note, created_at) VALUES (?,?,?,?,?)").run(v.scope, v.scope === "mine" ? req.user.id : null, v.name, v.note || null, nowIso());
      const kid = Number(info.lastInsertRowid);
      saveLines(kid, v.lines);
      return kid;
    });
    res.status(201);
    noStore(res).json(kitDto(db.prepare("SELECT * FROM cb_kits WHERE id = ?").get(id), visibleItems(db, req.user, {}), role, req.user.id, israelToday()));
  }));
  const needKit = (id, user, role, edit) => {
    const k = db.prepare("SELECT * FROM cb_kits WHERE id = ? AND (scope = 'tribe' OR owner_id = ?)").get(id, user.id);
    if (!k) throw new CbError(404, "NOT_FOUND", "הערכה לא נמצאה");
    if (edit && !(k.scope === "tribe" ? role === "editor" : k.owner_id === user.id)) throw new CbError(403, "FORBIDDEN_ROLE", "אין לכם הרשאה לשנות את הערכה הזאת");
    return k;
  };
  app.put("/api/cupboard/kits/:id", requireUser(), writeLim, h((req, res) => {
    const v = kitBody.omit({ scope: true }).parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const k = needKit(pid(req), req.user, role, true);
    checkKitItems({ ...v, scope: k.scope }, req.user, role);
    tx(db, () => {
      db.prepare("UPDATE cb_kits SET name = ?, note = ?, last_ok = NULL WHERE id = ?").run(v.name, v.note || null, k.id);
      saveLines(k.id, v.lines);
    });
    noStore(res).json(kitDto(db.prepare("SELECT * FROM cb_kits WHERE id = ?").get(k.id), visibleItems(db, req.user, {}), role, req.user.id, israelToday()));
  }));
  app.delete("/api/cupboard/kits/:id", requireUser(), writeLim, h((req, res) => {
    const role = roleOf(db, req.user);
    const k = needKit(pid(req), req.user, role, true);
    db.prepare("DELETE FROM cb_kits WHERE id = ?").run(k.id);
    noStore(res).json({ ok: true });
  }));
  // בדיקת שלמות בלחיצה אחת: מחשבת מול המלאי הנוכחי ושומרת מי בדק ומתי
  app.post("/api/cupboard/kits/:id/check", requireUser(), writeLim, h((req, res) => {
    const role = roleOf(db, req.user);
    const today = israelToday();
    const k = needKit(pid(req), req.user, role, false);
    const items = visibleItems(db, req.user, {});
    const view = kitView(k, items, today);
    const by = db.prepare("SELECT COALESCE(display_name, username) AS n FROM users WHERE id = ?").get(req.user.id)?.n ?? "";
    db.prepare("UPDATE cb_kits SET last_checked_at = ?, last_checked_by = ?, last_ok = ? WHERE id = ?").run(nowIso(), by, view.complete ? 1 : 0, k.id);
    noStore(res).json(kitDto(db.prepare("SELECT * FROM cb_kits WHERE id = ?").get(k.id), items, role, req.user.id, today));
  }));

  // ── תחליפים כשחסר ציוד ──
  app.get("/api/cupboard/substitutes", requireUser(), lim, h((req, res) => {
    const items = visibleItems(db, req.user, {});
    const pool = poolOf(items);
    const need = String(req.query.need ?? "").trim().slice(0, 120);
    if (need) return noStore(res).json({ suggestions: [substitutesFor(need, items, pool)] });
    const sid = Number(req.query.scheduleId);
    if (!Number.isInteger(sid) || sid < 1) throw new CbError(400, "VALIDATION", "כתבו מה חסר, או בחרו אירוע מהיומן");
    const ev = db.prepare("SELECT s.id, COALESCE(a.title, s.title, 'פעולה') AS title, a.equipment FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id WHERE s.id = ? AND s.user_id = ?").get(sid, req.user.id);
    if (!ev) throw new CbError(404, "NOT_FOUND", "האירוע לא נמצא ביומן שלכם");
    const list = shoppingList(needsOf(ev.equipment, groupSizeQ.parse(req.query.groupSize), minePrices(req.user.id)), items, pool);
    noStore(res).json({ title: ev.title, suggestions: list.lines.filter((l) => l.toBuy > 0).map((l) => ({ ...substitutesFor(l.text, items, pool), qty: l.qty, short: l.toBuy })) });
  }));

  // ── דוח שימוש: הכי בשימוש, ומה לא נגעו בו ──
  app.get("/api/cupboard/usage", requireUser(), lim, h((req, res) => {
    const days = Math.min(365, Math.max(30, Number(req.query.days) || 90));
    const today = israelToday();
    const since = addDays(today, -days);
    const sinceIso = `${since}T00:00:00.000Z`;
    const items = visibleItems(db, req.user, {});
    const ids = new Set(items.map((i) => i.id));
    const loans = new Map();
    for (const r of db.prepare("SELECT item_id AS id, COUNT(*) AS n, SUM(qty) AS units, MAX(taken_at) AS last FROM cb_loans WHERE taken_at >= ? GROUP BY item_id").all(sinceIso)) loans.set(r.id, r);
    const everLoaned = new Set(db.prepare("SELECT DISTINCT item_id AS id FROM cb_loans").all().map((r) => r.id));
    const used = new Map();
    for (const r of db.prepare("SELECT item_id AS id, COUNT(*) AS n, SUM(ABS(delta)) AS units, MAX(at) AS last FROM cb_events WHERE type = 'use' AND at >= ? GROUP BY item_id").all(sinceIso)) used.set(r.id, r);
    const everUsed = new Set(db.prepare("SELECT DISTINCT item_id AS id FROM cb_events WHERE type IN ('use','loan')").all().map((r) => r.id));
    // שימוש בקבוצות ציוד לפי היומן של כל המדריכים (אירועים שכבר היו בטווח)
    const groupUses = {};
    for (const r of db.prepare("SELECT gear_json FROM schedule WHERE date >= ? AND date <= ? AND COALESCE(gear_json, '') NOT IN ('', '[]') LIMIT 5000").all(since, today)) for (const g of parseGear(r.gear_json)) groupUses[g] = (groupUses[g] ?? 0) + 1;
    const rows = items
      .filter((i) => ids.has(i.id))
      .map((i) => {
        const l = loans.get(i.id);
        const u = used.get(i.id);
        const gu = i.group_id ? groupUses[i.group_id] ?? 0 : 0;
        const last = [l?.last, u?.last].filter(Boolean).sort().pop() ?? null;
        return { id: i.id, name: i.name, scope: i.scope, groupId: i.group_id || null, loans: l?.n ?? 0, loanedUnits: l?.units ?? 0, usedUnits: u?.units ?? 0, groupUses: gu, lastUsedAt: last, uses: (l?.n ?? 0) + (u?.n ?? 0), never: !everLoaned.has(i.id) && !everUsed.has(i.id), createdAt: i.created_at };
      });
    const top = rows.filter((r) => r.uses > 0 || r.groupUses > 0).sort((a, b) => b.uses - a.uses || b.groupUses - a.groupUses || a.name.localeCompare(b.name, "he")).slice(0, 10);
    // "לא נגעו": בלי השאלה ובלי שימוש בטווח, ובלי אירוע ביומן שהשתמש בקבוצה שלו, ולא פריט חדש מאוד
    const idle = rows.filter((r) => r.uses === 0 && r.groupUses === 0 && daysBetween(r.createdAt.slice(0, 10), today) >= 30).sort((a, b) => Number(b.never) - Number(a.never) || a.name.localeCompare(b.name, "he"));
    noStore(res).json({ days, since, top, idle, items: rows.length, note: "השימוש נספר לפי השאלות, צריכה שנרשמה והופעה של קבוצת הציוד באירועי היומן של כל המדריכים. פריט שנעשה בו שימוש בלי רישום לא ייספר." });
  }));

  // ── בדיקת שטח: תמונת מצב לטלפון, וסנכרון של ספירות שנעשו בלי קליטה ──
  app.get("/api/cupboard/field", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const items = visibleItems(db, req.user, {})
      .filter((i) => itemPerms(role, i, req.user.id).edit)
      .map((i) => ({ id: i.id, name: i.name, scope: i.scope, location: i.location || "", unit: i.unit || "", expected: availability(i, i.open_qty ?? 0), onLoan: i.open_qty ?? 0, damaged: i.qty_damaged, rev: i.rev }));
    noStore(res).json({ at: nowIso(), role, items });
  }));

  app.post("/api/cupboard/field-sync", requireUser(), writeLim, h((req, res) => {
    const v = fieldBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const prev = db.prepare("SELECT user_id, result_json FROM cb_field_batches WHERE batch_id = ?").get(v.batchId);
    if (prev) {
      if (prev.user_id !== req.user.id) throw new CbError(409, "BATCH_TAKEN", "מזהה האצווה כבר בשימוש");
      return noStore(res).json({ ...JSON.parse(prev.result_json), replay: true });
    }
    const touched = [];
    const result = tx(db, () => {
      const results = [];
      for (const c of v.counts) {
        const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(c.itemId);
        if (!row || row.archived || !itemPerms(role, row, req.user.id).edit) {
          results.push({ itemId: c.itemId, name: row && itemPerms(role, row, req.user.id).view ? row.name : "", status: row ? "forbidden" : "missing" });
          continue;
        }
        const open = openQty(db, row.id);
        const plan = planCount(row, open, c.counted);
        if (c.baseRev !== row.rev && !c.force) {
          results.push({ itemId: row.id, name: row.name, status: "conflict", counted: c.counted, expected: plan.expected, rev: row.rev });
          continue;
        }
        if (plan.delta === 0) {
          results.push({ itemId: row.id, name: row.name, status: "same", counted: c.counted, expected: plan.expected, delta: 0, rev: row.rev });
          continue;
        }
        updateItem(db, row.id, { qty: plan.newQty });
        logEvent(db, row.id, req.user.id, "field", plan.delta, `בדיקת שטח: ציפינו ל-${plan.expected}, נמצאו ${c.counted}`);
        touched.push(row.id);
        results.push({ itemId: row.id, name: row.name, status: "applied", counted: c.counted, expected: plan.expected, delta: plan.delta, rev: row.rev + 1 });
      }
      const out = { batchId: v.batchId, results, applied: results.filter((r) => r.status === "applied").length, same: results.filter((r) => r.status === "same").length, conflicts: results.filter((r) => r.status === "conflict").length, skipped: results.filter((r) => r.status === "forbidden" || r.status === "missing").length };
      db.prepare("INSERT INTO cb_field_batches (batch_id, user_id, result_json, created_at) VALUES (?,?,?,?)").run(v.batchId, req.user.id, JSON.stringify(out), nowIso());
      return out;
    });
    for (const id of touched) checkLow(db, id);
    noStore(res).json({ ...result, replay: false });
  }));

}
