// שלב 77: ארון ציוד ולוגיסטיקה. הלוגיקה הטהורה (בלי מסד נתונים), כדי שאפשר לבדוק אותה בלי שרת.
// זמינות, מצב מלאי, התאמת צורך לפריט, רשימת קניות, תקציב, רשימת אריזה, תחליפים, CSV, ובדיקת שטח.
import { GEAR_GROUPS, gearGroupsOf, isFreeText, isOptionalText } from "./gear.js";
import { estimateCost } from "./cost.js";
import { addDays, daysBetween, isDate, parseDateLoose } from "./cal76-core.js";

export const LIMITS = { name: 80, unit: 20, location: 80, note: 300, qty: 100_000, price: 100_000 };
export const EXPIRY_SOON_DAYS = 30;
export const GROUP_IDS = GEAR_GROUPS.map((g) => g.id);
const GROUP_LABEL = new Map(GEAR_GROUPS.map((g) => [g.id, g.label]));
export const groupLabel = (id) => GROUP_LABEL.get(id) ?? "";

export const stripMarks = (s) =>
  String(s ?? "")
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'״׳`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
export const normName = (s) => stripMarks(s).toLowerCase();
const round2 = (n) => Math.round(n * 100) / 100;

// ───────────────────────── זמינות ומצב ─────────────────────────

/** כמה יחידות פנויות עכשיו: הכול פחות פגומות ופחות מה שמושאל. אף פעם לא שלילי. */
export const availability = (it, open = 0) => Math.max(0, (it.qty | 0) - (it.qty_damaged | 0) - (open | 0));
/** יחידות תקינות שבבעלות הארון (גם אם מושאלות כרגע). */
export const soundUnits = (it) => Math.max(0, (it.qty | 0) - (it.qty_damaged | 0));

/**
 * מצב פריט לתצוגה.
 * stock: out (אזל) | low (מתחת למינימום) | loaned (הכול מושאל כרגע) | ok.
 * ההתראה על "נמוך" ו"אזל" נספרת לפי יחידות תקינות בארון, בלי מושאלות, כדי שהשאלה רגילה לא תצעק.
 */
export function itemState(it, open, today) {
  const available = availability(it, open);
  const sound = soundUnits(it);
  const min = it.min_qty | 0;
  let stock = "ok";
  if (sound === 0) stock = "out";
  else if (min > 0 && sound <= min) stock = "low";
  else if (available === 0) stock = "loaned";
  let expiry = null;
  let daysLeft = null;
  if (it.expires_at && isDate(it.expires_at)) {
    daysLeft = daysBetween(today, it.expires_at);
    expiry = daysLeft < 0 ? "expired" : daysLeft <= EXPIRY_SOON_DAYS ? "soon" : null;
  }
  const condition = (it.qty_damaged | 0) > 0 ? ((it.qty_damaged | 0) >= (it.qty | 0) ? "damaged" : "partial") : "ok";
  return { available, onLoan: open | 0, sound, stock, alert: stock === "out" || stock === "low", expiry, daysLeft, condition };
}

// ───────────────────────── התאמת צורך לפריט ─────────────────────────

const PREFIX = /^[והבכלמש](?=[א-ת]{3,})/;
/** מילים להשוואה: בלי ניקוד ובלי מספרים. אותיות שימוש בראש המילה מטופלות בהשוואה, לא כאן. */
export const tokensOf = (s) =>
  normName(s)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
/** כל הצורות של מילה בלי אות שימוש בראשה: "הכדורים" → הכדורים, כדורים, דורים. */
const variants = (t) => {
  const out = [t];
  for (let x = t; PREFIX.test(x); ) {
    x = x.replace(PREFIX, "");
    out.push(x);
  }
  return out;
};
const stem = (t) => variants(t).at(-1);
const tokEq = (a, b) => {
  const vb = variants(b);
  return variants(a).some((x) => vb.some((y) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))));
};

/**
 * הפריטים שמתאימים לצורך (טקסט חופשי כמו "כדורים" או "טוש לכל קבוצה").
 * קודם לפי שם, ואם אין, לפי קבוצת הציוד. מחזיר { items, how: "name" | "group" | null }.
 */
export function matchItems(needText, items) {
  const nt = tokensOf(needText);
  if (nt.length) {
    let best = 0;
    const scored = [];
    for (const it of items) {
      const tt = tokensOf(it.name);
      const score = tt.filter((t) => nt.some((n) => tokEq(t, n))).length;
      if (score > 0) {
        scored.push({ it, score });
        best = Math.max(best, score);
      }
    }
    if (scored.length) return { items: scored.filter((x) => x.score === best).map((x) => x.it), how: "name" };
  }
  const groups = gearGroupsOf(needText);
  if (groups.length) {
    const g = items.filter((it) => it.group_id && groups.includes(it.group_id));
    if (g.length) return { items: g, how: "group" };
  }
  return { items: [], how: null };
}

// ───────────────────────── צרכים מפעולות ─────────────────────────

/** צרכי ציוד של פעולה אחת: שורות מהאומדן, בלי "חופשי" (מקום, נעליים) ובלי "רשות". */
export function needsOf(equipment, groupSize, mine) {
  if (!String(equipment || "").trim()) return [];
  const est = estimateCost({ equipment, groupSize, mine });
  return est.lines.filter((l) => !isFreeText(l.item) && !isOptionalText(l.item)).map((l) => ({ text: l.item, qty: Math.max(1, Math.ceil(l.qty)), unitPrice: l.unitPrice, total: l.total, source: l.source }));
}

const needKey = (text) => tokensOf(text).map(stem).join(" ") || normName(text);

/** מאחד את אותו צורך מכמה פעולות: סוכם כמויות ושומר אילו פעולות צריכות אותו. */
export function aggregateNeeds(perEvent) {
  const map = new Map();
  for (const ev of perEvent) {
    for (const n of ev.needs) {
      const key = needKey(n.text);
      const cur = map.get(key) ?? { text: n.text, qty: 0, unitPrice: null, activities: [] };
      cur.qty += n.qty;
      if (cur.unitPrice == null && n.unitPrice != null) cur.unitPrice = n.unitPrice;
      if (ev.title && !cur.activities.includes(ev.title)) cur.activities.push(ev.title);
      map.set(key, cur);
    }
  }
  return [...map.values()];
}

/**
 * רשימת קניות: מה צריך מול מה שפנוי בארון. כל יחידה בארון נספרת פעם אחת (מחלקים את הפנוי בין הצרכים לפי הסדר).
 * pool: Map מזהה פריט → יחידות פנויות. מחזיר שורות { text, qty, have, toBuy, unitPrice, total, itemIds, activities, source }.
 */
export function shoppingList(needs, items, pool) {
  const left = new Map(pool);
  const lines = [];
  for (const n of needs) {
    const m = matchItems(n.text, items);
    let have = 0;
    for (const it of m.items) {
      const take = Math.min(left.get(it.id) ?? 0, n.qty - have);
      if (take > 0) {
        have += take;
        left.set(it.id, (left.get(it.id) ?? 0) - take);
      }
    }
    const toBuy = Math.max(0, n.qty - have);
    const priced = m.items.find((it) => it.price != null);
    const unitPrice = priced ? priced.price : n.unitPrice;
    lines.push({
      text: n.text,
      qty: n.qty,
      have,
      toBuy,
      unitPrice: unitPrice ?? null,
      total: toBuy > 0 && unitPrice != null ? round2(unitPrice * toBuy) : toBuy > 0 ? null : 0,
      itemIds: m.items.map((it) => it.id),
      activities: n.activities,
      source: priced ? "inventory" : n.unitPrice != null ? "prices" : "unknown",
    });
  }
  const buy = lines.filter((l) => l.toBuy > 0);
  return {
    lines,
    toBuy: buy.length,
    total: round2(buy.reduce((s, l) => s + (l.total ?? 0), 0)),
    unknown: buy.filter((l) => l.total == null).map((l) => l.text),
  };
}

/** תקציב: עלות מוערכת לכל פעולה, ולכל חודש (לפי תאריך הפעולה). המחירים מרשימת המחירים השמורה של המדריך. */
export function budgetOf(events, groupSize, mine) {
  const rows = events.map((ev) => {
    const est = ev.equipment ? estimateCost({ equipment: ev.equipment, groupSize, mine }) : null;
    return { id: ev.id, date: ev.date, title: ev.title, total: est ? est.total : 0, perParticipant: est ? est.perParticipant : 0, unknown: est ? est.unknown : [], hasEquipment: Boolean(est && est.lines.length) };
  });
  const months = new Map();
  for (const r of rows) {
    const m = r.date.slice(0, 7);
    const cur = months.get(m) ?? { month: m, total: 0, events: 0 };
    cur.total = round2(cur.total + r.total);
    cur.events += 1;
    months.set(m, cur);
  }
  return { events: rows, months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)), total: round2(rows.reduce((s, r) => s + r.total, 0)), groupSize };
}

// ───────────────────────── תחליפים ─────────────────────────

/** רעיונות לתחליף כשחסר ציוד, לפי קבוצת הציוד. בטיחות: לעזרה ראשונה אין תחליף מאולתר. */
export const SUBSTITUTES = {
  paper: ["דפי טיוטה שהצד השני שלהם נקי", "מחברות ישנות או פתקים", "חצאי דפים במקום דפים שלמים"],
  markers: ["עטים עבים או צבעי עיפרון", "גיר על הרצפה במקום לוח", "דפי מחברת מודבקים לדף גדול"],
  rope: ["חוטי צמר או סרטי בד", "שרוכים או חגורות קשורים", "שקיות אשפה מגולגלות לחבל"],
  timer: ["הטלפון של אחד המדריכים", "ספירה בקול רם בקבוצה"],
  ball: ["כדור מגרביים מגולגלות", "בקבוק פלסטיק ריק או בלון", "כדור מנייר מעוך שעטוף בסלוטייפ"],
  cones: ["בקבוקי פלסטיק עם מעט מים או חול", "תיקים, נעליים או גלילי חבל", "גיר או חבל שמקיפים שטח"],
  blindfold: ["צעיפים או חולצות", "מטפחות הצופים", "עיניים עצומות בהסכמה, בלי כיסוי"],
  music: ["הטלפון של מדריך עם רמקול נייד", "שירה משותפת או קצב במחיאות כפיים"],
  firstaid: ["להשאיל ערכה מהשבט או ממועדון שכן לפני הפעילות"],
  map: ["מפה מודפסת מהאתר או צילום מסך", "אפליקציית מפות בטלפון של המדריך"],
  water: ["ברזיה או מיכל מים גדול וכוסות", "הביאו בקבוקים מהבית לפי הודעה להורים"],
  lights: ["פנס הטלפון (לזמן קצר)", "נרות בכוסות, באישור ובפיקוח מדריך"],
  blankets: ["מעילים או בגדים חמים מקופלים", "קרטונים או שקי אשפה גדולים כמחצלת"],
  games: ["קלפים מנייר גזור", "קוביה מסימון על דף, או אפליקציית קוביה בטלפון"],
  bags: ["שקיות מהסופר או מהבית", "קופסאות ריקות"],
  tape: ["סיכות, מהדקים או פלסטלינה דביקה", "קשירה בחוט במקום הדבקה"],
};
/** קבוצות קרובות שאפשר להשתמש בהן במקום: אם אין חבל, אולי יש סרט הדבקה לחבר איתו. */
export const RELATED = { markers: ["paper"], paper: ["markers"], rope: ["tape"], tape: ["rope"], lights: ["timer"], blankets: ["bags"] };
export const NO_SUBSTITUTE = new Set(["firstaid"]);

export function substitutesFor(needText, items, pool) {
  const groups = gearGroupsOf(needText);
  const ideas = [];
  const inStock = [];
  const seen = new Set();
  const add = (it, via) => {
    const a = pool.get(it.id) ?? 0;
    if (a > 0 && !seen.has(it.id)) {
      seen.add(it.id);
      inStock.push({ id: it.id, name: it.name, available: a, location: it.location || "", via });
    }
  };
  for (const g of groups) {
    for (const idea of SUBSTITUTES[g] ?? []) if (!ideas.includes(idea)) ideas.push(idea);
    for (const it of items) if (it.group_id === g) add(it, "same");
    for (const r of RELATED[g] ?? []) for (const it of items) if (it.group_id === r) add(it, "related");
  }
  const exact = matchItems(needText, items).items;
  for (const it of exact) add(it, "same");
  return { need: needText, groups: groups.map((g) => ({ id: g, label: groupLabel(g) })), inStock, ideas, noSubstitute: groups.some((g) => NO_SUBSTITUTE.has(g)) };
}

// ───────────────────────── CSV ─────────────────────────

export const CSV_COLUMNS = ["שם", "כמות", "פגום", "מינימום", "יחידה", "מחיר", "מיקום", "תוקף", "קבוצה", "מתכלה", "הערה"];
const COL_ALIASES = {
  name: ["שם", "פריט", "שם הפריט", "name", "item"],
  qty: ["כמות", "qty", "quantity", "count"],
  damaged: ["פגום", "פגומים", "תקול", "damaged", "broken"],
  min: ["מינימום", "מלאי מינימלי", "סף", "min", "minimum"],
  unit: ["יחידה", "יח", "unit"],
  price: ["מחיר", "מחיר ליחידה", "price"],
  location: ["מיקום", "מדף", "קופסה", "location", "shelf"],
  expires: ["תוקף", "תאריך תפוגה", "פג תוקף", "expires", "expiry"],
  group: ["קבוצה", "קטגוריה", "group", "category"],
  consumable: ["מתכלה", "consumable"],
  note: ["הערה", "הערות", "note", "notes"],
};
const colKey = (h) => {
  const x = normName(h);
  return Object.keys(COL_ALIASES).find((k) => COL_ALIASES[k].some((a) => a.toLowerCase() === x)) ?? null;
};

/** נגד הזרקת נוסחאות בגיליון: תא טקסט שמתחיל ב-= + - @ מקבל גרש בהתחלה. */
export const csvSafe = (v) => {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};
const unsafe = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);
const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function itemsToCsv(items) {
  const lines = [CSV_COLUMNS.join(",")];
  for (const it of items) {
    lines.push(
      [csvSafe(it.name), it.qty, it.qty_damaged || 0, it.min_qty || 0, csvSafe(it.unit), it.price ?? "", csvSafe(it.location), it.expires_at ?? "", csvSafe(groupLabel(it.group_id)), it.consumable ? "כן" : "לא", csvSafe(it.note)].map(csvCell).join(","),
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

const YES = /^(כן|yes|y|true|1|v|✓)$/i;
const NO = /^(לא|no|n|false|0|)$/i;
const toInt = (s, max) => {
  const t = String(s ?? "").trim().replace(/,/g, "");
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? n : null;
};
const toPrice = (s) => {
  const t = String(s ?? "").trim().replace(/[₪\s]/g, "").replace(",", ".");
  if (t === "") return undefined;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n <= LIMITS.price ? n : null;
};
const groupFromText = (s) => {
  const t = normName(s);
  if (!t) return null;
  const byId = GEAR_GROUPS.find((g) => g.id === t);
  if (byId) return byId.id;
  const byLabel = GEAR_GROUPS.find((g) => normName(g.label) === t);
  return byLabel ? byLabel.id : undefined;
};

/** ממפה שורות CSV לפריטי ארון. שורה פגומה מדווחת בנפרד עם מספר שורה (הכותרת היא 1). */
export function mapItemsCsv(parsed, { maxRows = 300 } = {}) {
  const errors = [];
  const items = [];
  const cols = {};
  parsed.header.forEach((h, i) => {
    const k = colKey(h);
    if (k && cols[k] === undefined) cols[k] = i;
  });
  if (cols.name === undefined) return { items, errors: [{ row: 1, message: "בשורה הראשונה חייבת להופיע העמודה: שם (אפשר גם: כמות, מינימום, יחידה, מחיר, מיקום, תוקף, קבוצה, מתכלה, הערה)" }], columns: Object.keys(cols) };
  if (parsed.unterminatedQuote) errors.push({ row: 0, message: "יש מירכאות שלא נסגרו. בדקו את הקובץ" });
  if (parsed.rows.length > maxRows) errors.push({ row: 0, message: `אפשר לייבא עד ${maxRows} שורות בבת אחת` });
  parsed.rows.slice(0, maxRows).forEach((cells, i) => {
    const row = i + 2;
    const get = (k) => (cols[k] === undefined ? "" : unsafe(String(cells[cols[k]] ?? "").trim()));
    const name = stripMarks(get("name"));
    if (name.length < 2 || name.length > LIMITS.name) return errors.push({ row, message: `שם הפריט חייב להיות בין 2 ל-${LIMITS.name} תווים` });
    const qtyRaw = get("qty");
    const qty = qtyRaw === "" ? 1 : toInt(qtyRaw, LIMITS.qty);
    if (qty === null) return errors.push({ row, message: `כמות לא תקינה: "${qtyRaw}" (מספר שלם, עד ${LIMITS.qty})` });
    const dmgRaw = get("damaged");
    const damaged = dmgRaw === "" ? 0 : toInt(dmgRaw, LIMITS.qty);
    if (damaged === null || damaged > qty) return errors.push({ row, message: `מספר הפגומים "${dmgRaw}" לא תקין (מספר שלם, לא יותר מהכמות)` });
    const minRaw = get("min");
    const min = minRaw === "" ? 0 : toInt(minRaw, LIMITS.qty);
    if (min === null) return errors.push({ row, message: `מינימום לא תקין: "${minRaw}"` });
    const price = toPrice(get("price"));
    if (price === null) return errors.push({ row, message: `מחיר לא תקין: "${get("price")}"` });
    let expires = null;
    if (get("expires")) {
      expires = parseDateLoose(get("expires"));
      if (!expires) return errors.push({ row, message: `תאריך תוקף לא תקין: "${get("expires")}"` });
    }
    const gRaw = get("group");
    const group = gRaw ? groupFromText(gRaw) : null;
    if (group === undefined) return errors.push({ row, message: `קבוצת ציוד לא מוכרת: "${gRaw}"` });
    const cRaw = get("consumable");
    if (!YES.test(cRaw) && !NO.test(cRaw)) return errors.push({ row, message: `בעמודה "מתכלה" כתבו כן או לא (קיבלנו "${cRaw}")` });
    const note = get("note");
    if (note.length > LIMITS.note) return errors.push({ row, message: `הערה ארוכה מ-${LIMITS.note} תווים` });
    items.push({
      row,
      name,
      qty,
      damaged,
      min,
      unit: get("unit").slice(0, LIMITS.unit),
      price: price === undefined ? null : price,
      location: get("location").slice(0, LIMITS.location),
      expires,
      group,
      consumable: YES.test(cRaw),
      note,
    });
  });
  // שם כפול באותו קובץ: השורה השנייה היא כנראה טעות, לא פריט נוסף
  const seen = new Map();
  for (const it of items) {
    const k = normName(it.name);
    if (seen.has(k)) errors.push({ row: it.row, message: `"${it.name}" מופיע גם בשורה ${seen.get(k)}. אחדו לשורה אחת` });
    else seen.set(k, it.row);
  }
  return { items: items.filter((it) => seen.get(normName(it.name)) === it.row), errors, columns: Object.keys(cols) };
}

// ───────────────────────── בדיקת שטח ─────────────────────────

/**
 * ספירה בשטח: counted = כמה יחידות תקינות נמצאו בפועל בארון (לא פגומות ולא מושאלות).
 * הכמות הכוללת החדשה = ספירה + פגומות + מושאלות. אם הספירה קטנה ממה שהמערכת מצפה, ההפרש נרשם כחסר.
 */
export function planCount(item, open, counted) {
  const expected = availability(item, open);
  const newQty = counted + (item.qty_damaged | 0) + (open | 0);
  return { expected, counted, newQty, delta: newQty - (item.qty | 0) };
}

// ───────────────────────── הרשאות ─────────────────────────

/**
 * תפקיד בארון השבט: editor (עורך), member (חבר: רואה, שואל ומחזיר, מנהל ארון אישי), viewer (צפייה בלבד).
 * מנהל ראשי (SUPER) הוא תמיד עורך, כדי שאי אפשר יהיה לנעול אותו מחוץ לארון. שורה בטבלת התפקידים גוברת על ברירת המחדל.
 */
export function cupboardRole(user, rowRole) {
  if (user?.role === "ADMIN" && (user.staff ?? "SUPER") === "SUPER") return "editor";
  if (rowRole === "editor" || rowRole === "viewer") return rowRole;
  if (user?.role === "ADMIN" && user.staff === "VIEWER") return "viewer";
  return "member";
}

/** מה מותר לתפקיד על פריט. פריט אישי: רק לבעלים. פריט של השבט: לפי התפקיד. */
export function itemPerms(role, item, userId) {
  if (item.scope === "mine") {
    const own = item.owner_id === userId;
    return { view: own, edit: own, borrow: own };
  }
  return { view: true, edit: role === "editor", borrow: role !== "viewer" };
}

export { addDays };
