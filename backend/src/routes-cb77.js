// שלב 77 (חלק א): ארון ציוד. פריטים עם כמויות, התאמות ומצב, השאלות והחזרות (אטומיות), תמונות, קיבולת לשיבוץ,
// תפקידים, וייבוא/ייצוא CSV. הקשר ללוגיקה הטהורה: cb77-core.js. שאילתות משותפות: cb77-db.js.
import { stripImage } from "./p92.js";
import express from "express";
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { israelToday } from "./organizer.js";
import { GEAR_GROUPS, guessGroup } from "./gear.js";
import { CSV_MAX_CHARS, addDays, isDate, parseCsv } from "./cal76-core.js";
import { capacityMap } from "./resources.js";
import { GROUP_IDS, LIMITS, availability, cupboardRole, groupLabel, itemPerms, itemsToCsv, mapItemsCsv, normName } from "./cb77-core.js";
import { CbError, MAX_ITEMS, MAX_PHOTOS_TOTAL, MAX_PHOTO_BYTES, checkLow, isSuper, itemDto, logEvent, needItem, openQty, roleOf, searchItems, summaryOf, tx, updateItem, visibleItems } from "./cb77-db.js";

const dateStr = z.string().refine(isDate, "תאריך לא תקין");
const text = (n) => z.string().trim().max(n);
const qtyNum = z.number().int().min(0).max(LIMITS.qty);
const price = z.number().min(0).max(LIMITS.price).nullable();
const SCOPES = ["tribe", "mine"];
const PERSONAL_MAX = 300;

const itemFields = {
  name: z.string().trim().min(2, "שם הפריט קצר מדי").max(LIMITS.name),
  groupId: z.enum(GROUP_IDS).nullable().optional(),
  qty: qtyNum,
  min: qtyNum.optional(),
  unit: text(LIMITS.unit).optional(),
  price: price.optional(),
  location: text(LIMITS.location).optional(),
  note: text(LIMITS.note).optional(),
  expiresAt: dateStr.nullable().optional(),
  consumable: z.boolean().optional(),
};
const createBody = z.object({ scope: z.enum(SCOPES), ...itemFields }).strict();
const patchBody = z
  .object({ name: itemFields.name.optional(), groupId: itemFields.groupId, qty: qtyNum.optional(), min: itemFields.min, unit: itemFields.unit, price: itemFields.price, location: itemFields.location, note: itemFields.note, expiresAt: itemFields.expiresAt, consumable: itemFields.consumable, archived: z.boolean().optional(), rev: z.number().int().min(1).optional() })
  .strict();
const adjustBody = z.object({ delta: z.number().int().min(-LIMITS.qty).max(LIMITS.qty).refine((n) => n !== 0, "הכמות לא יכולה להיות 0"), reason: z.enum(["used", "bought", "found", "other"]).optional(), note: text(200).optional() }).strict();
const conditionBody = z.object({ action: z.enum(["damaged", "fixed", "lost", "discard"]), qty: z.number().int().min(1).max(LIMITS.qty), note: text(200).optional() }).strict();
const loanBody = z.object({ itemId: z.number().int().min(1), qty: z.number().int().min(1).max(LIMITS.qty), dueAt: dateStr.nullable().optional(), borrower: text(60).optional(), note: text(200).optional() }).strict();
const returnBody = z.object({ ok: qtyNum.optional(), damaged: qtyNum.optional(), lost: qtyNum.optional(), note: text(200).optional() }).strict();
const dueBody = z.object({ dueAt: dateStr.nullable() }).strict();
const importBody = z.object({ csv: z.string().min(1).max(CSV_MAX_CHARS), scope: z.enum(SCOPES), mode: z.enum(["preview", "apply"]), onExisting: z.enum(["skip", "update"]).default("skip"), partial: z.boolean().optional() }).strict();
const roleBody = z.object({ role: z.enum(["editor", "viewer", "member"]) }).strict();

const MAGIC = [
  { mime: "image/jpeg", test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", test: (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
];
export const sniffImage = (buf) => (Buffer.isBuffer(buf) ? MAGIC.find((m) => m.test(buf))?.mime ?? null : null);

const reasonType = { used: "use", bought: "buy", found: "found", other: "adjust" };
const round2 = (n) => Math.round(n * 100) / 100;

export function registerCupboardRoutes(app, { db, limiter, fail, requireUser }) {
  const lim = limiter(60_000, 240);
  const writeLim = limiter(60_000, 90);
  const bulkLim = limiter(60_000, 12);
  const photoLim = limiter(60_000, 40);
  const nameOf = (uid) => db.prepare("SELECT COALESCE(display_name, username) AS n FROM users WHERE id = ?").get(uid)?.n ?? "מדריך/ה";
  const noStore = (res) => res.set("Cache-Control", "no-store");
  const pid = (req, key = "id") => {
    const n = Number(req.params[key]);
    if (!Number.isInteger(n) || n < 1) throw new CbError(404, "NOT_FOUND", "לא נמצא");
    return n;
  };
  /** עוטף מטפל: שגיאת ארון (CbError) הופכת לתשובה עם קוד ומשפט בעברית, כל השאר ממשיך לטיפול הכללי של האתר. */
  const h = (fn) => (req, res, next) => {
    try {
      return fn(req, res, next);
    } catch (e) {
      if (e instanceof CbError) return res.status(e.status).json(fail(e.code, e.message));
      throw e;
    }
  };
  const cleanRow = (v) => ({
    name: v.name,
    group_id: v.groupId === undefined ? undefined : v.groupId,
    qty: v.qty,
    min_qty: v.min,
    unit: v.unit === undefined ? undefined : v.unit || null,
    price: v.price === undefined ? undefined : v.price === null ? null : round2(v.price),
    location: v.location === undefined ? undefined : v.location || null,
    note: v.note === undefined ? undefined : v.note || null,
    expires_at: v.expiresAt === undefined ? undefined : v.expiresAt,
    consumable: v.consumable === undefined ? undefined : v.consumable ? 1 : 0,
  });
  const dupe = (scope, ownerId, name, exceptId = 0) =>
    db
      .prepare("SELECT id, name FROM cb_items WHERE scope = ? AND COALESCE(owner_id, 0) = ? AND archived = 0 AND id <> ?")
      .all(scope, ownerId ?? 0, exceptId)
      .find((r) => normName(r.name) === normName(name));

  // ── מי אני בארון ──
  app.get("/api/cupboard/me", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    noStore(res).json({ role, today: israelToday(), can: { editTribe: role === "editor", borrow: role !== "viewer", manageRoles: isSuper(req.user) }, groups: GEAR_GROUPS.map((g) => ({ id: g.id, label: g.label })) });
  }));

  // ── פריטים ──
  app.get("/api/cupboard/items", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const scope = ["tribe", "mine", "all"].includes(String(req.query.scope)) ? String(req.query.scope) : "all";
    const today = israelToday();
    let items = visibleItems(db, req.user, { scope, archived: req.query.archived === "1" }).map((r) => itemDto(r, role, req.user.id, today));
    const summary = summaryOf(items);
    const q = String(req.query.q ?? "").slice(0, 80);
    if (q) items = searchItems(items, q);
    const status = String(req.query.status ?? "");
    if (status === "alert") items = items.filter((d) => d.alert);
    else if (status === "expiry") items = items.filter((d) => d.expiry);
    else if (status === "loaned") items = items.filter((d) => d.onLoan > 0);
    else if (status === "damaged") items = items.filter((d) => d.damaged > 0);
    noStore(res).json({ items, summary, role });
  }));

  app.post("/api/cupboard/items", requireUser(), writeLim, h((req, res) => {
    const v = createBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    if (v.scope === "tribe" && role !== "editor") throw new CbError(403, "FORBIDDEN_ROLE", "רק עורכי הארון יכולים להוסיף פריטים לארון השבט");
    const ownerId = v.scope === "mine" ? req.user.id : null;
    const count = db.prepare("SELECT COUNT(*) AS n FROM cb_items WHERE scope = ? AND COALESCE(owner_id, 0) = ?").get(v.scope, ownerId ?? 0).n;
    if (count >= (v.scope === "mine" ? PERSONAL_MAX : MAX_ITEMS)) throw new CbError(409, "LIMIT", "הגעתם למספר הפריטים המרבי בארון הזה");
    const d = dupe(v.scope, ownerId, v.name);
    if (d) throw new CbError(409, "DUPLICATE", `כבר יש בארון פריט בשם "${d.name}". עדכנו את הכמות שלו במקום להוסיף עוד אחד`);
    const c = cleanRow({ ...v, groupId: v.groupId === undefined ? guessGroup(v.name) : v.groupId });
    const id = tx(db, () => {
      const info = db
        .prepare("INSERT INTO cb_items (scope, owner_id, created_by, name, group_id, qty, min_qty, unit, price, location, note, expires_at, consumable, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(v.scope, ownerId, req.user.id, c.name, c.group_id ?? null, c.qty, c.min_qty ?? 0, c.unit ?? null, c.price ?? null, c.location ?? null, c.note ?? null, c.expires_at ?? null, c.consumable ?? 0, nowIso(), nowIso());
      const newId = Number(info.lastInsertRowid);
      logEvent(db, newId, req.user.id, "create", c.qty, "נוסף לארון");
      checkLow(db, newId);
      return newId;
    });
    res.status(201);
    noStore(res).json(itemDto(needItem(db, req.user, id, role), role, req.user.id, israelToday()));
  }));

  app.get("/api/cupboard/items/:id", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const row = needItem(db, req.user, pid(req), role);
    const today = israelToday();
    const history = db
      .prepare("SELECT e.id, e.type, e.delta, e.qty_after AS qtyAfter, e.damaged_after AS damagedAfter, e.note, e.at, COALESCE(u.display_name, u.username) AS by FROM cb_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.item_id = ? ORDER BY e.id DESC LIMIT 80")
      .all(row.id);
    const loans = db
      .prepare("SELECT id, user_id AS userId, borrower, qty, returned_qty AS returnedQty, damaged_qty AS damaged, lost_qty AS lost, taken_at AS takenAt, due_at AS dueAt, returned_at AS returnedAt, note FROM cb_loans WHERE item_id = ? ORDER BY (returned_at IS NULL) DESC, id DESC LIMIT 25")
      .all(row.id)
      .map((l) => ({ ...l, mine: l.userId === req.user.id, outstanding: l.returnedAt ? 0 : l.qty - l.returnedQty, overdue: !l.returnedAt && !!l.dueAt && l.dueAt < today }));
    const kits = db.prepare("SELECT k.id, k.name, ki.qty FROM cb_kit_items ki JOIN cb_kits k ON k.id = ki.kit_id WHERE ki.item_id = ? AND (k.scope = 'tribe' OR k.owner_id = ?)").all(row.id, req.user.id);
    noStore(res).json({ item: itemDto(row, role, req.user.id, today), history, loans, kits });
  }));

  app.patch("/api/cupboard/items/:id", requireUser(), writeLim, h((req, res) => {
    const v = patchBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role, "edit");
    tx(db, () => {
      const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(id);
      if (v.rev !== undefined && v.rev !== row.rev) throw new CbError(409, "CONFLICT", "מישהו אחר שינה את הפריט הזה בינתיים. רעננו ונסו שוב");
      if (v.name !== undefined && normName(v.name) !== normName(row.name)) {
        const d = dupe(row.scope, row.owner_id, v.name, id);
        if (d) throw new CbError(409, "DUPLICATE", `כבר יש בארון פריט בשם "${d.name}"`);
      }
      const c = cleanRow(v);
      const set = {};
      for (const [k, val] of Object.entries(c)) if (val !== undefined && k !== "qty") set[k] = val;
      if (v.archived !== undefined) {
        if (v.archived && openQty(db, id) > 0) throw new CbError(409, "HAS_LOANS", "אי אפשר להעביר לארכיון פריט שמושאל. קודם מחזירים");
        set.archived = v.archived ? 1 : 0;
      }
      let delta = 0;
      if (v.qty !== undefined && v.qty !== row.qty) {
        const open = openQty(db, id);
        if (v.qty < row.qty_damaged + open) throw new CbError(409, "INSUFFICIENT", `אי אפשר להוריד ל-${v.qty}: ${row.qty_damaged} פגומים ו-${open} מושאלים`);
        delta = v.qty - row.qty;
        set.qty = v.qty;
      }
      updateItem(db, id, set);
      if (delta) logEvent(db, id, req.user.id, "adjust", delta, "עריכת כמות");
      else if (Object.keys(set).length) logEvent(db, id, req.user.id, v.archived === undefined ? "edit" : v.archived ? "archive" : "restore", 0, "");
      checkLow(db, id);
    });
    noStore(res).json(itemDto(needItem(db, req.user, id, role), role, req.user.id, israelToday()));
  }));

  app.delete("/api/cupboard/items/:id", requireUser(), writeLim, h((req, res) => {
    const role = roleOf(db, req.user);
    const id = pid(req);
    const row = needItem(db, req.user, id, role, "edit");
    if (openQty(db, id) > 0) throw new CbError(409, "HAS_LOANS", "אי אפשר למחוק פריט שמושאל. קודם מחזירים אותו");
    db.prepare("DELETE FROM cb_items WHERE id = ?").run(id);
    if (row.scope === "tribe") audit(db, req.user.username, "cupboard.item.delete", { id, name: row.name });
    noStore(res).json({ ok: true });
  }));

  app.post("/api/cupboard/items/:id/adjust", requireUser(), writeLim, h((req, res) => {
    const v = adjustBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role, "edit");
    tx(db, () => {
      const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(id);
      const open = openQty(db, id);
      const next = row.qty + v.delta;
      if (next > LIMITS.qty) throw new CbError(400, "VALIDATION", "הכמות גדולה מדי");
      if (next < row.qty_damaged + open) throw new CbError(409, "INSUFFICIENT", `אי אפשר להוריד כל כך הרבה: ${row.qty_damaged} פגומים ו-${open} מושאלים, ובארון יש ${availability(row, open)} פנויים`);
      updateItem(db, id, { qty: next });
      logEvent(db, id, req.user.id, reasonType[v.reason ?? "other"], v.delta, v.note ?? "");
      checkLow(db, id);
    });
    noStore(res).json(itemDto(needItem(db, req.user, id, role), role, req.user.id, israelToday()));
  }));

  app.post("/api/cupboard/items/:id/condition", requireUser(), writeLim, h((req, res) => {
    const v = conditionBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role, "edit");
    tx(db, () => {
      const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(id);
      const free = availability(row, openQty(db, id));
      const n = v.qty;
      const set = {};
      if (v.action === "damaged") {
        if (n > free) throw new CbError(409, "INSUFFICIENT", `אפשר לסמן כפגומות רק יחידות פנויות. פנויות עכשיו: ${free}`);
        set.qty_damaged = row.qty_damaged + n;
      } else if (v.action === "fixed") {
        if (n > row.qty_damaged) throw new CbError(409, "INSUFFICIENT", `יש רק ${row.qty_damaged} יחידות פגומות`);
        set.qty_damaged = row.qty_damaged - n;
      } else if (v.action === "lost") {
        if (n > free) throw new CbError(409, "INSUFFICIENT", `אפשר לדווח כאבודות רק יחידות פנויות. פנויות עכשיו: ${free}. יחידה מושאלת שלא חזרה מדווחים בהחזרה`);
        set.qty = row.qty - n;
      } else {
        if (n > row.qty_damaged) throw new CbError(409, "INSUFFICIENT", `יש רק ${row.qty_damaged} יחידות פגומות`);
        set.qty_damaged = row.qty_damaged - n;
        set.qty = row.qty - n;
      }
      updateItem(db, id, set);
      logEvent(db, id, req.user.id, v.action, n, v.note ?? "");
      checkLow(db, id);
    });
    noStore(res).json(itemDto(needItem(db, req.user, id, role), role, req.user.id, israelToday()));
  }));

  // ── תמונה: גוף גולמי (דחוס בדפדפן), בדיקת סוג לפי בתים ולא לפי כותרת, בלי SVG ──
  app.put("/api/cupboard/items/:id/photo", requireUser(), photoLim, express.raw({ type: () => true, limit: "120kb" }), h((req, res) => {
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role, "edit");
    const buf = stripImage(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)); // שלב 92: בלי EXIF ומיקום
    const mime = sniffImage(buf);
    if (!mime) throw new CbError(415, "BAD_IMAGE", "הקובץ חייב להיות תמונה מסוג JPG, PNG או WebP");
    if (buf.length > MAX_PHOTO_BYTES) throw new CbError(413, "TOO_LARGE", `התמונה גדולה מדי (עד ${Math.round(MAX_PHOTO_BYTES / 1024)}KB אחרי הדחיסה)`);
    const total = db.prepare("SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM cb_photos WHERE item_id <> ?").get(id).n;
    if (total + buf.length > MAX_PHOTOS_TOTAL) throw new CbError(409, "LIMIT", "נפח התמונות בארון מלא. מחקו תמונות ישנות");
    db.prepare("INSERT INTO cb_photos (item_id, mime, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(item_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at").run(id, mime, buf, nowIso());
    noStore(res).json({ ok: true, photoV: db.prepare("SELECT updated_at FROM cb_photos WHERE item_id = ?").get(id).updated_at });
  }));
  app.get("/api/cupboard/items/:id/photo", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role);
    const p = db.prepare("SELECT mime, data FROM cb_photos WHERE item_id = ?").get(id);
    if (!p) throw new CbError(404, "NOT_FOUND", "אין תמונה לפריט");
    res.set({ "Content-Type": p.mime, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" }).send(Buffer.from(p.data));
  }));
  app.delete("/api/cupboard/items/:id/photo", requireUser(), writeLim, h((req, res) => {
    const role = roleOf(db, req.user);
    const id = pid(req);
    needItem(db, req.user, id, role, "edit");
    db.prepare("DELETE FROM cb_photos WHERE item_id = ?").run(id);
    noStore(res).json({ ok: true });
  }));

  // ── השאלות ──
  const loanDto = (l, role, userId, today) => {
    const p = itemPerms(role, { scope: l.scope, owner_id: l.owner_id }, userId);
    const outstanding = l.returned_at ? 0 : l.qty - l.returned_qty;
    return {
      id: l.id,
      itemId: l.item_id,
      itemName: l.name,
      scope: l.scope,
      borrower: l.borrower,
      mine: l.user_id === userId,
      qty: l.qty,
      outstanding,
      returnedQty: l.returned_qty,
      damaged: l.damaged_qty,
      lost: l.lost_qty,
      takenAt: l.taken_at,
      dueAt: l.due_at || null,
      returnedAt: l.returned_at || null,
      overdue: !l.returned_at && !!l.due_at && l.due_at < today,
      note: l.note || "",
      canReturn: !l.returned_at && (l.user_id === userId || p.edit),
    };
  };
  app.get("/api/cupboard/loans", requireUser(), lim, h((req, res) => {
    const role = roleOf(db, req.user);
    const today = israelToday();
    const all = req.query.status === "all";
    const rows = db
      .prepare(
        `SELECT l.*, i.name, i.scope, i.owner_id FROM cb_loans l JOIN cb_items i ON i.id = l.item_id
          WHERE (i.scope = 'tribe' OR i.owner_id = ?) ${all ? "" : "AND l.returned_at IS NULL"}
          ORDER BY (l.returned_at IS NULL) DESC, (l.due_at IS NULL), l.due_at, l.id DESC LIMIT ${all ? 250 : 400}`,
      )
      .all(req.user.id);
    noStore(res).json({ loans: rows.map((l) => loanDto(l, role, req.user.id, today)), today });
  }));

  app.post("/api/cupboard/loans", requireUser(), writeLim, h((req, res) => {
    const v = loanBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const today = israelToday();
    const item = needItem(db, req.user, v.itemId, role, "borrow");
    if (item.archived) throw new CbError(409, "ARCHIVED", "הפריט בארכיון");
    if (v.dueAt && (v.dueAt < today || v.dueAt > addDays(today, 400))) throw new CbError(400, "VALIDATION", "תאריך ההחזרה חייב להיות מהיום ועד שנה קדימה");
    const own = nameOf(req.user.id);
    const elseWho = v.borrower && v.borrower.trim() && v.borrower.trim() !== own;
    if (elseWho && !itemPerms(role, item, req.user.id).edit) throw new CbError(403, "FORBIDDEN_ROLE", "רק עורכי הארון רושמים השאלה על שם מישהו אחר");
    const borrower = elseWho ? v.borrower.trim() : own;
    const loanId = tx(db, () => {
      // קוראים שוב בתוך הטרנזקציה: זה מה שמונע שתי השאלות מקבילות של היחידה האחרונה
      const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(v.itemId);
      const free = availability(row, openQty(db, v.itemId));
      if (v.qty > free) throw new CbError(409, "INSUFFICIENT", free === 0 ? `אין עכשיו יחידות פנויות של "${row.name}"` : `פנויות כרגע רק ${free} יחידות של "${row.name}"`);
      const info = db.prepare("INSERT INTO cb_loans (item_id, user_id, borrower, qty, taken_at, due_at, note) VALUES (?,?,?,?,?,?,?)").run(v.itemId, req.user.id, borrower, v.qty, nowIso(), v.dueAt ?? null, v.note || null);
      updateItem(db, v.itemId, {});
      logEvent(db, v.itemId, req.user.id, "loan", v.qty, `${borrower}${v.dueAt ? `, עד ${v.dueAt}` : ""}`);
      return Number(info.lastInsertRowid);
    });
    const l = db.prepare("SELECT l.*, i.name, i.scope, i.owner_id FROM cb_loans l JOIN cb_items i ON i.id = l.item_id WHERE l.id = ?").get(loanId);
    res.status(201);
    noStore(res).json(loanDto(l, role, req.user.id, today));
  }));

  app.post("/api/cupboard/loans/:id/return", requireUser(), writeLim, h((req, res) => {
    const v = returnBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const today = israelToday();
    const id = pid(req);
    const pre = db.prepare("SELECT l.*, i.scope, i.owner_id FROM cb_loans l JOIN cb_items i ON i.id = l.item_id WHERE l.id = ?").get(id);
    if (!pre) throw new CbError(404, "NOT_FOUND", "ההשאלה לא נמצאה");
    needItem(db, req.user, pre.item_id, role);
    if (pre.user_id !== req.user.id && !itemPerms(role, pre, req.user.id).edit) throw new CbError(403, "FORBIDDEN_ROLE", "רק מי שרשם את ההשאלה או עורך הארון יכולים לרשום החזרה");
    tx(db, () => {
      const l = db.prepare("SELECT * FROM cb_loans WHERE id = ?").get(id);
      if (!l || l.returned_at) throw new CbError(409, "ALREADY_RETURNED", "ההשאלה הזאת כבר הוחזרה");
      const out = l.qty - l.returned_qty;
      const none = v.ok === undefined && v.damaged === undefined && v.lost === undefined;
      const ok = none ? out : v.ok ?? 0;
      const dmg = v.damaged ?? 0;
      const lost = v.lost ?? 0;
      const sum = ok + dmg + lost;
      if (sum < 1) throw new CbError(400, "VALIDATION", "רשמו לפחות יחידה אחת");
      if (sum > out) throw new CbError(409, "INSUFFICIENT", `בהשאלה הזאת נשארו ${out} יחידות להחזיר`);
      const row = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(l.item_id);
      const set = {};
      if (dmg) set.qty_damaged = row.qty_damaged + dmg;
      if (lost) set.qty = row.qty - lost;
      updateItem(db, l.item_id, set);
      const done = l.returned_qty + sum === l.qty;
      db.prepare("UPDATE cb_loans SET returned_qty = returned_qty + ?, damaged_qty = damaged_qty + ?, lost_qty = lost_qty + ?, returned_at = ? WHERE id = ?").run(sum, dmg, lost, done ? nowIso() : null, id);
      if (ok) logEvent(db, l.item_id, req.user.id, "return", ok, l.borrower);
      if (dmg) logEvent(db, l.item_id, req.user.id, "damaged", dmg, `הוחזר פגום: ${l.borrower}${v.note ? `. ${v.note}` : ""}`);
      if (lost) logEvent(db, l.item_id, req.user.id, "lost", lost, `לא הוחזר: ${l.borrower}${v.note ? `. ${v.note}` : ""}`);
      if (dmg || lost) checkLow(db, l.item_id);
    });
    const l = db.prepare("SELECT l.*, i.name, i.scope, i.owner_id FROM cb_loans l JOIN cb_items i ON i.id = l.item_id WHERE l.id = ?").get(id);
    noStore(res).json(loanDto(l, role, req.user.id, today));
  }));

  app.patch("/api/cupboard/loans/:id", requireUser(), writeLim, h((req, res) => {
    const v = dueBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    const today = israelToday();
    const id = pid(req);
    const l = db.prepare("SELECT l.*, i.name, i.scope, i.owner_id FROM cb_loans l JOIN cb_items i ON i.id = l.item_id WHERE l.id = ?").get(id);
    if (!l) throw new CbError(404, "NOT_FOUND", "ההשאלה לא נמצאה");
    needItem(db, req.user, l.item_id, role);
    if (l.user_id !== req.user.id && !itemPerms(role, l, req.user.id).edit) throw new CbError(403, "FORBIDDEN_ROLE", "רק מי שרשם את ההשאלה או עורך הארון יכולים לשנות מועד החזרה");
    if (l.returned_at) throw new CbError(409, "ALREADY_RETURNED", "ההשאלה הזאת כבר הוחזרה");
    if (v.dueAt && (v.dueAt < today || v.dueAt > addDays(today, 400))) throw new CbError(400, "VALIDATION", "תאריך ההחזרה חייב להיות מהיום ועד שנה קדימה");
    db.prepare("UPDATE cb_loans SET due_at = ? WHERE id = ?").run(v.dueAt, id);
    noStore(res).json(loanDto({ ...l, due_at: v.dueAt }, role, req.user.id, today));
  }));

  // ── כמה יש בארון לכל קבוצת ציוד (לשיבוץ ביומן לפי כמות) ──
  app.get("/api/cupboard/capacity", requireUser(), lim, h((req, res) => {
    const cap = capacityMap(db);
    const counts = Object.fromEntries(db.prepare("SELECT group_id AS g, COUNT(*) AS n FROM cb_items WHERE scope = 'tribe' AND archived = 0 AND group_id IS NOT NULL GROUP BY group_id").all().map((r) => [r.g, r.n]));
    noStore(res).json({ groups: Object.entries(cap).map(([id, have]) => ({ id, label: groupLabel(id), have, items: counts[id] ?? 0 })) });
  }));

  // ── תפקידים (מנהל ראשי בלבד) ──
  app.get("/api/cupboard/roles", requireUser(), lim, h((req, res) => {
    if (!isSuper(req.user)) throw new CbError(403, "FORBIDDEN_ROLE", "רק מנהל ראשי מנהל תפקידים בארון");
    const explicit = new Map(db.prepare("SELECT user_id, role FROM cb_roles").all().map((r) => [r.user_id, r.role]));
    const users = db
      .prepare("SELECT id, username, display_name, role, staff_role FROM users WHERE disabled = 0 ORDER BY COALESCE(display_name, username) COLLATE NOCASE LIMIT 500")
      .all()
      .map((u) => {
        const eff = cupboardRole({ role: u.role, staff: u.role === "ADMIN" ? u.staff_role ?? "SUPER" : null }, explicit.get(u.id));
        return { id: u.id, name: u.display_name || u.username, username: u.username, role: eff, explicit: explicit.get(u.id) ?? null, locked: u.role === "ADMIN" && (u.staff_role ?? "SUPER") === "SUPER" };
      });
    noStore(res).json({ users });
  }));
  app.put("/api/cupboard/roles/:userId", requireUser(), writeLim, h((req, res) => {
    if (!isSuper(req.user)) throw new CbError(403, "FORBIDDEN_ROLE", "רק מנהל ראשי מנהל תפקידים בארון");
    const v = roleBody.parse(req.body ?? {});
    const uid = pid(req, "userId");
    const u = db.prepare("SELECT id, username, role, staff_role FROM users WHERE id = ? AND disabled = 0").get(uid);
    if (!u) throw new CbError(404, "NOT_FOUND", "המשתמש לא נמצא");
    if (u.role === "ADMIN" && (u.staff_role ?? "SUPER") === "SUPER") throw new CbError(409, "LOCKED", "מנהל ראשי הוא תמיד עורך הארון, ואי אפשר לשנות את זה");
    if (v.role === "member") db.prepare("DELETE FROM cb_roles WHERE user_id = ?").run(uid);
    else db.prepare("INSERT INTO cb_roles (user_id, role, set_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, set_by = excluded.set_by, updated_at = excluded.updated_at").run(uid, v.role, req.user.username, nowIso());
    audit(db, req.user.username, "cupboard.role", { user: u.username, role: v.role });
    noStore(res).json({ ok: true, userId: uid, role: v.role });
  }));

  // ── CSV ──
  app.get("/api/cupboard/export.csv", requireUser(), bulkLim, h((req, res) => {
    const scope = req.query.scope === "mine" ? "mine" : "tribe";
    const rows = visibleItems(db, req.user, { scope });
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="cupboard-${scope}.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).send(itemsToCsv(rows));
  }));

  app.post("/api/cupboard/import", requireUser(), bulkLim, h((req, res) => {
    const v = importBody.parse(req.body ?? {});
    const role = roleOf(db, req.user);
    if (v.scope === "tribe" && role !== "editor") throw new CbError(403, "FORBIDDEN_ROLE", "רק עורכי הארון יכולים לייבא לארון השבט");
    const ownerId = v.scope === "mine" ? req.user.id : null;
    const mapped = mapItemsCsv(parseCsv(v.csv));
    const has = new Set(mapped.columns);
    const existing = new Map(db.prepare("SELECT * FROM cb_items WHERE scope = ? AND COALESCE(owner_id, 0) = ?").all(v.scope, ownerId ?? 0).map((r) => [normName(r.name), r]));
    const errors = [...mapped.errors];
    const plan = [];
    for (const it of mapped.items) {
      const cur = existing.get(normName(it.name));
      if (!cur) plan.push({ ...it, action: "create" });
      else if (v.onExisting === "skip") plan.push({ ...it, action: "skip", id: cur.id });
      else {
        const qty = has.has("qty") ? it.qty : cur.qty;
        const dmg = has.has("damaged") ? it.damaged : cur.qty_damaged;
        const open = openQty(db, cur.id);
        if (qty < dmg + open) errors.push({ row: it.row, message: `"${it.name}": הכמות ${qty} קטנה ממה שפגום (${dmg}) ומושאל (${open})` });
        else plan.push({ ...it, action: "update", id: cur.id, qty, damaged: dmg });
      }
    }
    const room = (v.scope === "mine" ? PERSONAL_MAX : MAX_ITEMS) - existing.size;
    const creates = plan.filter((p) => p.action === "create").length;
    if (creates > room) errors.push({ row: 0, message: `בארון הזה אפשר להוסיף עוד ${Math.max(0, room)} פריטים בלבד` });
    const counts = { create: creates, update: plan.filter((p) => p.action === "update").length, skip: plan.filter((p) => p.action === "skip").length };
    const view = plan.slice(0, 100).map((p) => ({ row: p.row, name: p.name, qty: p.qty, action: p.action }));
    if (v.mode === "preview") return noStore(res).json({ applied: false, counts, rows: view, errors, columns: mapped.columns });
    if (errors.length && !v.partial) return noStore(res).json({ applied: false, counts, rows: view, errors, columns: mapped.columns, blocked: true });
    if (creates > room) return noStore(res).json({ applied: false, counts, rows: view, errors, columns: mapped.columns, blocked: true });
    const touched = [];
    tx(db, () => {
      for (const p of plan) {
        if (p.action === "create") {
          const info = db
            .prepare("INSERT INTO cb_items (scope, owner_id, created_by, name, group_id, qty, qty_damaged, min_qty, unit, price, location, note, expires_at, consumable, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
            .run(v.scope, ownerId, req.user.id, p.name, p.group ?? guessGroup(p.name), p.qty, p.damaged, p.min, p.unit || null, p.price, p.location || null, p.note || null, p.expires, p.consumable ? 1 : 0, nowIso(), nowIso());
          const nid = Number(info.lastInsertRowid);
          logEvent(db, nid, req.user.id, "import", p.qty, "יובא מקובץ");
          touched.push(nid);
        } else if (p.action === "update") {
          const set = {};
          if (has.has("qty")) set.qty = p.qty;
          if (has.has("damaged")) set.qty_damaged = p.damaged;
          if (has.has("min")) set.min_qty = p.min;
          if (has.has("unit")) set.unit = p.unit || null;
          if (has.has("price")) set.price = p.price;
          if (has.has("location")) set.location = p.location || null;
          if (has.has("expires")) set.expires_at = p.expires;
          if (has.has("group")) set.group_id = p.group;
          if (has.has("consumable")) set.consumable = p.consumable ? 1 : 0;
          if (has.has("note")) set.note = p.note || null;
          const before = existing.get(normName(p.name));
          updateItem(db, p.id, set);
          logEvent(db, p.id, req.user.id, "import", has.has("qty") ? p.qty - before.qty : 0, "עודכן מקובץ");
          touched.push(p.id);
        }
      }
    });
    for (const id of touched) checkLow(db, id);
    audit(db, req.user.username, "cupboard.import", { scope: v.scope, ...counts });
    noStore(res).json({ applied: true, counts, rows: view, errors, columns: mapped.columns });
  }));

}
