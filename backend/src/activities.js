import { nowIso } from "./db.js";
import { takeQuota } from "./t82-quota.js";
import { gearLoad } from "./gear.js";
import { notifyAdmins } from "./notify.js";
import { scrubDeep } from "./guest-guard.js";
import { hasAccess } from "./access-tags.js";
import { privacyScan } from "./privacy-scan.js";
import { dataVersion, memo } from "./perf88-core.js";
import { buildIndex, entryOf, fixedQuery, parseQuery, rank, snippetTerms } from "./library-search.js";
import { x90Emit } from "./x90-events.js";
import { fieldRows, publicField, testedIds } from "./field-evidence.js";

export function rowToActivity(r) {
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    durationMin: r.duration_min,
    author: r.author,
    instructor: r.instructor,
    instructorRole: r.instructor_role,
    tribe: r.tribe,
    battalion: r.battalion || "",
    ageGroup: r.age_group,
    groupSize: r.group_size,
    leadingValue: r.leading_value,
    equipment: r.equipment,
    safetyNotes: r.safety_notes,
    conclusionNote: r.conclusion_note,
    activeScouting: !!r.active_scouting,
    energeticMode: !!r.energetic_mode,
    isSeed: !!r.is_seed,
    ownerId: r.owner_id ?? null,
    kind: r.kind ?? null,
    status: r.status,
    tags: JSON.parse(r.tags_json),
    methods: JSON.parse(r.methods_json),
    stages: JSON.parse(r.stages_json),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    research: (() => { try { return r.research_json ? JSON.parse(r.research_json) : null; } catch { return null; } })(),
    verified: r.verified_at ? { at: r.verified_at, note: r.verified_note || "" } : null,
  };
}

const n = (v) => (v === undefined ? null : v);

export function insertActivity(db, input) {
  // שלב 82: מכסה יומית של פעולות חדשות לפי תפקיד (לא חל על זרע ולא על אורחים)
  if (input.ownerId != null && !input.isSeed) takeQuota(db, "create", input.ownerId);
  // שלב 63: פעולה שנוצרה בלי חשבון: בלי קישורים, מיילים וטלפונים בטקסט החופשי
  const a = input.ownerId == null && !input.isSeed ? scrubDeep(input) : input;
  const t = nowIso();
  const res = db
    .prepare(
      `INSERT INTO activities (title, duration_min, author, instructor, instructor_role, tribe, battalion, age_group,
        group_size, leading_value, equipment, safety_notes, conclusion_note, active_scouting, energetic_mode, is_seed,
        status, tags_json, methods_json, stages_json, created_at, updated_at, owner_id, kind)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      a.title,
      a.durationMin,
      n(a.author),
      n(a.instructor),
      n(a.instructorRole),
      a.tribe || "שבט מעוז",
      n(a.battalion),
      a.ageGroup,
      a.groupSize ?? 20,
      a.leadingValue,
      a.equipment,
      a.safetyNotes,
      n(a.conclusionNote),
      a.activeScouting ? 1 : 0,
      a.energeticMode ? 1 : 0,
      a.isSeed ? 1 : 0,
      a.status || "PUBLISHED",
      JSON.stringify(a.tags || []),
      JSON.stringify(a.methods || []),
      JSON.stringify(a.stages),
      t,
      t,
      a.ownerId ?? null,
      a.kind ?? null,
    );
  const newId = Number(res.lastInsertRowid);
  if (a.research) db.prepare("UPDATE activities SET research_json = ? WHERE id = ?").run(JSON.stringify(a.research), newId);
  if ((a.status || "PUBLISHED") === "PENDING") {
    // שלב 74: אם נמצאו פרטים אישיים אפשריים, האדמין רואה את זה כבר בהתראה
    const pii = privacyScan({ title: a.title, leadingValue: a.leadingValue, equipment: a.equipment, safetyNotes: a.safetyNotes, conclusionNote: a.conclusionNote, stages: a.stages || [], tags: a.tags || [] }).count;
    notifyAdmins(db, "pending", `פעולה חדשה ממתינה לאישור: ${a.title}${pii ? ` (נמצאו ${pii} פרטים אישיים אפשריים, כדאי לבדוק)` : ""}`, "/admin");
  }
  // שלב 90: Webhook "פעולה נוצרה" לבעלים (אם הגדיר). רק מזהה, שם ומצב, בלי תוכן הפעולה
  if (a.ownerId != null && !a.isSeed) x90Emit(db, a.ownerId, "activity.created", { id: newId, title: a.title, status: a.status || "PUBLISHED", ageGroup: a.ageGroup });
  return newId;
}

export function updateActivity(db, id, a) {
  db.prepare(
    `UPDATE activities SET title=?, duration_min=?, author=?, instructor=?, instructor_role=?, tribe=?, battalion=?,
      age_group=?, group_size=?, leading_value=?, equipment=?, safety_notes=?, conclusion_note=?, tags_json=?,
      methods_json=?, stages_json=?, updated_at=? WHERE id=?`,
  ).run(
    a.title,
    a.durationMin,
    n(a.author),
    n(a.instructor),
    n(a.instructorRole),
    a.tribe,
    n(a.battalion),
    a.ageGroup,
    a.groupSize,
    a.leadingValue,
    a.equipment,
    a.safetyNotes,
    n(a.conclusionNote),
    JSON.stringify(a.tags || []),
    JSON.stringify(a.methods || []),
    JSON.stringify(a.stages),
    nowIso(),
    id,
  );
}

export function getActivity(db, id, { includeArchived = false } = {}) {
  const r = db.prepare("SELECT * FROM activities WHERE id = ?").get(id);
  if (!r) return null;
  // PENDING = waiting for approval, UNLISTED = made without an account (שלב 63): not in the shared library, but the direct link works
  if (!includeArchived && r.status !== "PUBLISHED" && r.status !== "PENDING" && r.status !== "UNLISTED") return null;
  return rowToActivity(r);
}

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => "\\" + c);

/** The editable content of an activity, used for version history. */
export function snapshotOf(a) {
  const { title, author, instructor, instructorRole, tribe, battalion, ageGroup, groupSize, leadingValue, equipment, safetyNotes, conclusionNote, tags, methods, stages, durationMin } = a;
  return { title, author, instructor, instructorRole, tribe, battalion, ageGroup, groupSize, leadingValue, equipment, safetyNotes, conclusionNote, tags, methods, stages, durationMin };
}

const RATING_SQL = "(SELECT AVG(stars) FROM ratings r WHERE r.activity_id = activities.id)";
const RATING_COUNT_SQL = "(SELECT COUNT(*) FROM ratings r WHERE r.activity_id = activities.id)";
const RUN_COUNT_SQL = "(SELECT COUNT(*) FROM runs u WHERE u.activity_id = activities.id)";
const INSTRUCTOR_COUNT_SQL = "(SELECT COUNT(DISTINCT u.user_id) FROM runs u WHERE u.activity_id = activities.id)";

// שלב 143: מקבל רשימת מונחים לפי סדר עדיפות (הביטוי השלם, המילים, ואותן מילים בלי קידומת וסיומת) ומחזיר קטע סביב ההתאמה הראשונה
function snippetFor(a, terms) {
  if (!terms.length) return "";
  const pools = [...a.stages.map((s) => `${s.name}: ${s.content}`), a.equipment, a.safetyNotes, a.conclusionNote || ""];
  for (const t of terms) {
    const needle = t.toLowerCase();
    for (const text of pools) {
      const flat = String(text ?? "").replace(/\s+/g, " ");
      const i = flat.toLowerCase().indexOf(needle);
      if (i >= 0) {
        const from = Math.max(0, i - 50);
        return (from > 0 ? "…" : "") + flat.slice(from, i + t.length + 90) + (i + t.length + 90 < flat.length ? "…" : "");
      }
    }
  }
  return "";
}

// שלב 143: אינדקס החיפוש לפי התאמה. נבנה פעם אחת ומתבטל בכל שינוי בטבלת הפעולות. בלי מנגנון גרסאות (אין db.function) נבנה בכל קריאה.
const searchIndexStore = new WeakMap();
function searchIndex(db) {
  const ver = dataVersion(db, ["activities"]);
  const hit = searchIndexStore.get(db);
  if (ver !== null && hit && hit.ver === ver && Date.now() - hit.at < 10 * 60_000) return hit.index;
  const index = buildIndex(db.prepare("SELECT * FROM activities").all().map(rowToActivity));
  if (ver !== null) searchIndexStore.set(db, { ver, at: Date.now(), index });
  return index;
}

/** טוען פעולות לפי רשימת מזהים (מספרים שלמים מהמסד), ומחזיר אותן באותו סדר. */
function loadRows(db, ids) {
  const clean = ids.filter(Number.isInteger);
  if (!clean.length) return [];
  const byId = new Map(db.prepare(`SELECT * FROM activities WHERE id IN (${clean.join(",")})`).all().map((r) => [r.id, rowToActivity(r)]));
  return clean.map((id) => byId.get(id)).filter(Boolean);
}

/** דירוג לפי התאמה של כל הפעולות שעוברות את שאר המסננים, ועוד רמזים לתצוגה (תיקון כתיב, חלוקה למילים). */
function rankCandidates(db, parsed, whereSql, params, f) {
  const index = searchIndex(db);
  const ids = db.prepare(`SELECT id FROM activities WHERE ${whereSql}`).all(...params).map((r) => r.id);
  const entries = [];
  for (const id of ids) {
    let e = index.byId.get(id);
    if (!e) {
      const r = db.prepare("SELECT * FROM activities WHERE id = ?").get(id);
      if (r) e = entryOf(rowToActivity(r));
    }
    if (e) entries.push(e);
  }
  const grade = f.age ? null : parsed.grade;
  const opts = { grade, known: index.known, wide: f.wide === "1" };
  const res = rank(entries, parsed, opts);
  const info = { terms: parsed.terms, ignored: parsed.ignored, dropped: res.dropped, partial: res.partial, hidden: res.hidden, intent: { grade, minutes: parsed.minutes }, didYouMean: null, suggest: [] };
  // מעט תוצאות, או התאמה חלקית בלבד (מילה שלא נמצאה נזרקה): מציעים את הכתיב המתוקן אם הוא נותן יותר התאמות מלאות
  if ((res.items.length < 3 || res.partial) && parsed.terms.length) {
    const fixed = fixedQuery(index, parsed);
    if (fixed) {
      const again = rank(entries, parseQuery(fixed), opts);
      const fullNow = res.items.filter((i) => i.full).length;
      if (again.items.filter((i) => i.full).length > fullNow) info.didYouMean = { q: fixed, total: again.items.length };
    }
  }
  if (!res.items.length && parsed.terms.length >= 2) {
    info.suggest = parsed.terms
      .map((t, i) => ({ q: t, total: res.counts[i] }))
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 3);
  }
  return { ranked: res.items, info };
}

export function searchActivities(db, f = {}) {
  const where = [f.includeArchived ? "1=1" : "status = 'PUBLISHED'"];
  const p = [];
  // שלב 143: החיפוש החופשי מדורג בקוד (library-search.js) ולא ב-LIKE. כאן נשארים רק שאר המסננים
  const q = typeof f.q === "string" ? f.q.trim() : "";
  const parsed = q ? parseQuery(q) : null;
  if (f.minRating) {
    where.push(`${RATING_SQL} >= ?`);
    p.push(f.minRating);
  }
  if (f.field) {
    // שלב 145: רק פעולות שנבדקו בשטח (field-evidence.js). המזהים הם מספרים שלמים שהגיעו מהמסד, ולכן בטוח לשרשר אותם
    const tested = testedIds(db);
    where.push(tested.length ? `id IN (${tested.join(",")})` : "1=0");
  }
  if (f.age) {
    where.push("age_group = ?");
    p.push(f.age);
  }
  if (f.value) {
    where.push("leading_value LIKE ? ESCAPE '\\'");
    p.push(`%${escapeLike(f.value)}%`);
  }
  if (f.method) {
    where.push("methods_json LIKE ? ESCAPE '\\'");
    p.push(`%"${escapeLike(f.method)}"%`);
  }
  if (f.ids) {
    const ids = f.ids.split(",").map(Number);
    where.push(`id IN (${ids.map(() => "?").join(",")})`);
    p.push(...ids);
  }
  if (f.tag) {
    where.push("tags_json LIKE ? ESCAPE '\\'");
    p.push(`%"${escapeLike(f.tag)}"%`);
  }
  if (f.kind) {
    where.push("kind = ?");
    p.push(f.kind);
  }
  if (f.minDuration) {
    where.push("duration_min >= ?");
    p.push(f.minDuration);
  }
  if (f.maxDuration) {
    where.push("duration_min <= ?");
    p.push(f.maxDuration);
  }
  if (f.since) {
    // שלב 74: רק פעולות חדשות מאז רגע מסוים (חיפושים שמורים בשרת). לא נחשף בכתובת הציבורית: הסכמה של הרשימה לא כוללת אותו
    where.push("created_at > ?");
    p.push(String(f.since));
  }
  if (f.energetic) where.push("energetic_mode = 1");
  if (f.scouting) where.push("active_scouting = 1");
  if (f.minSize) {
    where.push("group_size >= ?");
    p.push(f.minSize);
  }
  if (f.maxSize) {
    where.push("group_size <= ?");
    p.push(f.maxSize);
  }
  if (f.author) {
    where.push("(author LIKE ? ESCAPE '\\' OR instructor LIKE ? ESCAPE '\\')");
    p.push(`%${escapeLike(f.author)}%`, `%${escapeLike(f.author)}%`);
  }
  // שלב 73: בדיקת בעלות עצמית (Object.hasOwn), כדי ש-"constructor" או "__proto__" לא ייכנסו ל-ORDER BY גם אם האימות ייחלש
  const ORDERS =
    {
      duration: "duration_min ASC, id ASC",
      title: "title COLLATE NOCASE ASC",
      new: "created_at DESC, id DESC",
      rating: `COALESCE(${RATING_SQL}, 0) DESC, ${RATING_COUNT_SQL} DESC, id DESC`,
      popular: `(${RATING_COUNT_SQL} + ${RUN_COUNT_SQL}) DESC, COALESCE(${RATING_SQL}, 0) DESC, id DESC`,
      // שלב 145: נבדקו בשטח קודם (field-evidence.js), ואז לפי כמה מדריכים הפעילו וכמה הפעלות יש
      ...(f.sort === "field" ? { field: `CASE WHEN id IN (${testedIds(db).join(",") || "NULL"}) THEN 0 ELSE 1 END, ${INSTRUCTOR_COUNT_SQL} DESC, ${RUN_COUNT_SQL} DESC, id DESC` } : {}),
    };
  const order = (Object.hasOwn(ORDERS, f.sort) && ORDERS[f.sort]) || "created_at DESC, id DESC";
  const page = Math.max(1, f.page || 1);
  const pageSize = Math.min(50, Math.max(1, f.pageSize || 12));
  // שלב 143: עם חיפוש חופשי, ברירת המחדל היא מיון לפי התאמה. מיון אחר שנבחר במפורש חל על התוצאות שנמצאו
  const relevance = !!parsed && (f.sort === undefined || f.sort === "relevance");
  let ranked = null;
  let info = null;
  if (parsed) {
    if (parsed.empty) {
      ranked = [];
      info = { terms: [], ignored: [], dropped: [], partial: false, hidden: 0, intent: { grade: null, minutes: null }, didYouMean: null, suggest: [] };
    } else ({ ranked, info } = rankCandidates(db, parsed, where.join(" AND "), p, f));
    info.sort = relevance ? "relevance" : f.sort || "new";
    if (!relevance) {
      // המזהים הם מספרים שלמים שהגיעו מהמסד, ולכן בטוח לשרשר אותם ישירות
      where.push(ranked.length ? `id IN (${ranked.map((r) => r.id).join(",")})` : "1=0");
    }
  }
  const w = where.join(" AND ");
  let total;
  let items;
  // שלב 74: תגיות נגישות (f.access, מופרדות בפסיק) נגזרות מהטקסט, כמו "ציוד קל", ולכן גם הן מסוננות בקוד
  const accessIds = f.access ? String(f.access).split(",").filter(Boolean) : [];
  const inCode = !!(f.lightGear || accessIds.length);
  // "ציוד קל" נגזר מטקסט חופשי, ולכן מסננים בקוד ולא ב-SQL
  const keep = (a) => (!f.lightGear || gearLoad(a.equipment) <= 1) && hasAccess(a, accessIds);
  const from = (page - 1) * pageSize;
  if (relevance) {
    if (inCode) {
      const all = loadRows(db, ranked.map((r) => r.id)).filter(keep);
      total = all.length;
      items = all.slice(from, from + pageSize);
    } else {
      total = ranked.length;
      items = loadRows(db, ranked.slice(from, from + pageSize).map((r) => r.id));
    }
  } else if (inCode) {
    const all = db.prepare(`SELECT * FROM activities WHERE ${w} ORDER BY ${order}`).all(...p).map(rowToActivity).filter(keep);
    total = all.length;
    items = all.slice(from, from + pageSize);
  } else {
    total = db.prepare(`SELECT COUNT(*) AS c FROM activities WHERE ${w}`).get(...p).c;
    items = db
      .prepare(`SELECT * FROM activities WHERE ${w} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...p, pageSize, from)
      .map(rowToActivity);
  }
  // שלב 64: שתי שאילתות מקובצות לכל העמוד, במקום שתיים לכל פעולה
  if (items.length) {
    const ids = items.map((a) => a.id);
    const ph = ids.map(() => "?").join(",");
    const rat = new Map(db.prepare(`SELECT activity_id AS id, COUNT(*) AS c, AVG(stars) AS avg FROM ratings WHERE activity_id IN (${ph}) GROUP BY activity_id`).all(...ids).map((r) => [r.id, r]));
    const field = fieldRows(db, ids);
    const terms = parsed && !parsed.empty ? snippetTerms(parsed) : [];
    const via = ranked ? new Map(ranked.map((r) => [r.id, r.via])) : null;
    for (const a of items) {
      const r = rat.get(a.id);
      a.rating = { count: r ? r.c : 0, average: r ? Math.round(r.avg * 10) / 10 : 0 };
      const fr = field.get(a.id);
      a.runCount = fr?.runs ?? 0;
      a.field = publicField(fr);
      if (terms.length) a.snippet = snippetFor(a, terms);
      const v = via?.get(a.id);
      if (v?.length) a.matchedVia = v.slice(0, 2);
    }
  }
  return info ? { items, total, page, pageSize, search: info } : { items, total, page, pageSize };
}

/** הצעות להשלמה אוטומטית בחיפוש: שמות פעולות, ערכים ותגיות מהמאגר המאושר. */
export function suggestTerms(db, q, limit = 8) {
  const needle = String(q || "").trim().toLowerCase();
  if (needle.length < 2) return [];
  const out = [];
  const seen = new Set();
  const add = (text, type) => {
    const k = text.toLowerCase();
    if (!seen.has(k) && k.includes(needle) && out.length < limit) {
      seen.add(k);
      out.push({ text, type });
    }
  };
  const rows = db.prepare("SELECT title, leading_value, tags_json FROM activities WHERE status = 'PUBLISHED'").all();
  for (const r of rows) add(r.title, "title");
  for (const r of rows) add(r.leading_value, "value");
  for (const r of rows) for (const t of JSON.parse(r.tags_json)) add(t, "tag");
  return out;
}

// שלב 88: כל הפעולות שפורסמו, מפוענחות פעם אחת ונשמרות במטמון עד שטבלת הפעולות משתנה (או 5 דקות).
// הערכים הפנימיים מוקפאים, וכל קורא מקבל עותק רדוד של כל פעולה, כך שקוד שמוסיף שדות (ציון, סיבה) לא משנה את המטמון.
const deepFreeze = (o) => {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
};
export function publishedActivities(db) {
  const list = memo(db, "published-activities", { tables: ["activities"], ttlMs: 5 * 60_000 }, () =>
    db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED'").all().map((r) => deepFreeze(rowToActivity(r))),
  );
  return list.map((a) => ({ ...a }));
}
