// שלב 82 (ליבה): ניהול שבט, תפקידים ואדמין. כללים טהורים בלי מסד.
// שני צירים נפרדים של הרשאה:
//  (1) תפקיד בשבט לכל מדריך (tribe_role): מדריך, רכז שכבה (עם שכבות), רכז שבט. חדש בשלב הזה.
//  (2) תפקיד צוות לאדמינים (staff_role, משלב 52): אדמין ראשי, תוכן, משתמשים, צופה. לא השתנה.
// אדמין (role = ADMIN) מקבל את כל יכולות הרכזים, ומעליהן מה שתפקיד הצוות שלו מתיר.
import { GRADES } from "./shared/constants.js";

export const TRIBE_ROLES = {
  guide: { label: "מדריך", desc: "יוצר ועורך את הפעולות שלו, משבץ ביומן ומריץ בשטח." },
  grade_lead: { label: "רכז שכבה", desc: "כמו מדריך, ובנוסף רואה ומאשר פעולות של השכבות שלו ורואה בקשות של מדריכים בשכבות." },
  tribe_lead: { label: "רכז שבט", desc: "כמו רכז שכבה בכל השכבות, ובנוסף מאשר בקשות הרשאה ורואה דוח פעילות מדריכים (בלי תוכן)." },
};
export const TRIBE_KEYS = Object.keys(TRIBE_ROLES);

/** השכבות לפי רשימת קבוצות הגיל של האתר ("כיתה ז' - מעורב" -> "ז'"). */
export { GRADES };
const bare = (g) => String(g ?? "").replace(/["'׳״`]/g, "").trim();
export function gradeOf(ageGroup) {
  const m = String(ageGroup ?? "").match(/כיתה\s+([^\s-]+)/);
  if (!m) return null;
  return GRADES.find((x) => bare(x) === bare(m[1])) ?? null;
}
export const cleanGrades = (list) => [...new Set((Array.isArray(list) ? list : []).map((g) => GRADES.find((x) => bare(x) === bare(g))).filter(Boolean))];

/**
 * היכולות של משתמש. user: {role, staff, tribeRole, grades}.
 * כל יכולת: {key, label, allowed, why}. משמשת גם את המסך "מה אני יכול לעשות" וגם את טבלת ההרשאות.
 */
export const CAPABILITIES = [
  ["own", "ליצור, לערוך ולמחוק את הפעולות שלי"],
  ["calendar", "לשבץ פעולות ביומן שלי ולהריץ במצב שטח"],
  ["request", "לבקש הרשאה נוספת מרכז"],
  ["grade_view", "לראות פעולות של השכבות שלי שממתינות לאישור"],
  ["grade_approve", "לאשר או לדחות פעולות בשכבות שלי"],
  ["all_grades", "לראות ולאשר פעולות בכל השכבות"],
  ["requests", "לאשר בקשות הרשאה של מדריכים"],
  ["guides_report", "לראות דוח פעילות מדריכים (כניסות ופעולות, בלי תוכן)"],
  ["users", "לנהל חשבונות: תפקידים, השעיה, העברת בעלות, ייבוא"],
  ["settings", "לשנות הגדרות שבט, מכסות ותחזוקה מתוזמנת"],
];
export function capabilities(u) {
  const admin = u?.role === "ADMIN";
  const staff = admin ? u.staff || "SUPER" : null;
  const tr = admin ? "tribe_lead" : TRIBE_KEYS.includes(u?.tribeRole) ? u.tribeRole : "guide";
  const lead = tr === "grade_lead" || tr === "tribe_lead";
  const grades = tr === "grade_lead" ? cleanGrades(u?.grades) : [];
  const has = {
    own: true,
    calendar: true,
    request: !admin,
    grade_view: lead && (tr === "tribe_lead" || grades.length > 0) && (!admin || staff !== "USERS"),
    grade_approve: lead && (tr === "tribe_lead" || grades.length > 0) && (!admin || staff === "SUPER" || staff === "CONTENT"),
    all_grades: tr === "tribe_lead" && (!admin || staff !== "USERS"),
    requests: tr === "tribe_lead" && (!admin || staff === "SUPER" || staff === "USERS"),
    guides_report: tr === "tribe_lead" && (!admin || staff !== "CONTENT"),
    users: admin && (staff === "SUPER" || staff === "USERS"),
    settings: admin && staff === "SUPER",
  };
  const why = (k) => {
    if (has[k]) return k === "grade_view" || k === "grade_approve" ? (tr === "tribe_lead" ? "כל השכבות" : `השכבות שלך: ${grades.join(", ")}`) : "";
    if (k === "request") return "לאדמין אין צורך לבקש";
    if (["users", "settings"].includes(k)) return admin ? "תפקיד הצוות שלך לא כולל את זה" : "רק לאדמין";
    if (k === "grade_view" || k === "grade_approve") return tr === "grade_lead" && !grades.length ? "עוד לא הוגדרו לך שכבות" : "לרכז שכבה או רכז שבט";
    return "לרכז שבט";
  };
  return {
    tribeRole: tr,
    tribeLabel: admin ? `אדמין (${staff})` : TRIBE_ROLES[tr].label,
    grades: tr === "tribe_lead" ? GRADES : grades,
    items: CAPABILITIES.map(([key, label]) => ({ key, label, allowed: !!has[key], why: why(key) })),
    can: (k) => !!has[k],
  };
}

/** טבלת ההרשאות הגלויה: שורה לכל יכולת, עמודה לכל תפקיד */
export function permissionMatrix() {
  const cols = [
    { key: "guide", label: "מדריך", u: { role: "INSTRUCTOR", tribeRole: "guide" } },
    { key: "grade_lead", label: "רכז שכבה", u: { role: "INSTRUCTOR", tribeRole: "grade_lead", grades: ["ז'"] } },
    { key: "tribe_lead", label: "רכז שבט", u: { role: "INSTRUCTOR", tribeRole: "tribe_lead" } },
    { key: "admin", label: "אדמין ראשי", u: { role: "ADMIN", staff: "SUPER" } },
  ];
  const caps = cols.map((c) => capabilities(c.u));
  return { columns: cols.map(({ key, label }) => ({ key, label })), rows: CAPABILITIES.map(([key, label]) => ({ key, label, allowed: caps.map((c) => c.items.find((i) => i.key === key).allowed) })) };
}

/** האם משתמש רשאי לטפל בפעולה של קבוצת גיל מסוימת */
export function mayDecideGrade(u, ageGroup) {
  const c = capabilities(u);
  if (!c.can("grade_approve")) return false;
  if (c.tribeRole === "tribe_lead") return true;
  const g = gradeOf(ageGroup);
  return !!g && c.grades.includes(g);
}

// ───────── השעיה זמנית ─────────
export const isSuspended = (u, now = Date.now()) => !!u?.suspended_until && Date.parse(u.suspended_until) > now;
export const suspensionOver = (u, now = Date.now()) => !!u?.suspended_until && Date.parse(u.suspended_until) <= now;

// ───────── אישור כפול לפעולות מסוכנות ─────────
/** משפט האישור שצריך להקליד. כולל את המספר כדי שאי אפשר יהיה לאשר "בעיוורון" פעולה על הרבה משתמשים. */
export const confirmPhrase = (action, count = 1) => `${action} ${count}`;
export const confirmed = (given, action, count = 1) => String(given ?? "").replace(/\s+/g, " ").trim() === confirmPhrase(action, count);

// ───────── ייבוא משתמשים מ-CSV עם תצוגה מקדימה ─────────
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const IMPORT_MAX = 100;
function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
const HEAD = {
  name: ["שם", "שם מלא", "displayname", "name"],
  username: ["שם משתמש", "username", "user"],
  email: ["מייל", "אימייל", "email", "e-mail"],
  role: ["תפקיד", "role"],
  grades: ["שכבות", "שכבה", "grades", "grade"],
};
const ROLE_IN = { "מדריך": "guide", "מדריכה": "guide", guide: "guide", "רכז שכבה": "grade_lead", "רכזת שכבה": "grade_lead", grade_lead: "grade_lead", "רכז שבט": "tribe_lead", "רכזת שבט": "tribe_lead", tribe_lead: "tribe_lead" };

/**
 * פענוח CSV של משתמשים. שורת כותרת אופציונלית (שם, שם משתמש, מייל, תפקיד, שכבות).
 * existing: {usernames:Set(lowercase), emails:Set(lowercase)} לבדיקת כפילויות מול המסד.
 * @returns {{rows: {line, displayName, username, email, tribeRole, grades, errors[], warnings[]}[], ok: number, bad: number}}
 */
export function parseUsersCsv(text, existing = { usernames: new Set(), emails: new Set() }) {
  const lines = String(text ?? "").replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], ok: 0, bad: 0, error: "הקובץ ריק" };
  let cols = { name: 0, username: 1, email: 2, role: 3, grades: 4 };
  const first = splitCsvLine(lines[0]).map((s) => s.toLowerCase());
  const isHead = first.some((c) => Object.values(HEAD).flat().includes(c));
  if (isHead) {
    cols = {};
    for (const [k, names] of Object.entries(HEAD)) {
      const i = first.findIndex((c) => names.includes(c));
      if (i >= 0) cols[k] = i;
    }
    if (cols.name === undefined) return { rows: [], ok: 0, bad: 0, error: "חסרה עמודת שם" };
  }
  const body = isHead ? lines.slice(1) : lines;
  if (body.length > IMPORT_MAX) return { rows: [], ok: 0, bad: 0, error: `עד ${IMPORT_MAX} משתמשים בכל ייבוא (בקובץ ${body.length})` };
  const seenU = new Set();
  const seenE = new Set();
  const rows = body.map((l, i) => {
    const c = splitCsvLine(l);
    const get = (k) => (cols[k] === undefined ? "" : (c[cols[k]] ?? "").trim());
    const errors = [];
    const warnings = [];
    const displayName = get("name").replace(/\s+/g, " ").slice(0, 60);
    if (displayName.length < 2) errors.push("חסר שם (לפחות 2 תווים)");
    let username = (get("username") || displayName).replace(/\s+/g, ".").replace(/[^A-Za-z0-9_.֐-׿-]/g, "").slice(0, 26);
    if (username.length < 3) errors.push("שם משתמש קצר מדי");
    if (/^\+?\d[\d\s-]{6,}$/.test(username)) errors.push("שם משתמש לא יכול להיראות כמו טלפון");
    const lu = username.toLowerCase();
    if (existing.usernames.has(lu)) warnings.push("שם המשתמש תפוס: יתווסף מספר בסוף");
    if (seenU.has(lu)) warnings.push("שם משתמש כפול בקובץ: יתווסף מספר בסוף");
    seenU.add(lu);
    const email = get("email").toLowerCase();
    if (email && !EMAIL_RE.test(email)) errors.push("כתובת מייל לא תקינה");
    if (email && (existing.emails.has(email) || seenE.has(email))) errors.push("המייל כבר קיים");
    if (email) seenE.add(email);
    const rawRole = get("role");
    const tribeRole = rawRole ? ROLE_IN[rawRole.toLowerCase()] ?? null : "guide";
    if (!tribeRole) errors.push(`תפקיד לא מוכר: ${rawRole}`);
    const grades = cleanGrades(get("grades").split(/[|/ ]+/).filter(Boolean));
    if (tribeRole === "grade_lead" && !grades.length) warnings.push("רכז שכבה בלי שכבות: יוכל לאשר רק אחרי שיוגדרו");
    return { line: i + (isHead ? 2 : 1), displayName, username, email: email || null, tribeRole: tribeRole ?? "guide", grades: tribeRole === "grade_lead" ? grades : [], errors, warnings };
  });
  const ok = rows.filter((r) => !r.errors.length).length;
  return { rows, ok, bad: rows.length - ok };
}

// ───────── מכסות לפי תפקיד ─────────
export const QUOTA_KINDS = { ai: "בקשות AI ביום", create: "פעולות חדשות ביום" };
export const DEFAULT_QUOTAS = { guide: { ai: 100, create: 60 }, grade_lead: { ai: 150, create: 80 }, tribe_lead: { ai: 200, create: 100 }, admin: { ai: 0, create: 0 } };
/** 0 = בלי הגבלה */
export function quotaFor(quotas, u, kind) {
  const key = u?.role === "ADMIN" ? "admin" : TRIBE_KEYS.includes(u?.tribeRole) ? u.tribeRole : "guide";
  const q = quotas?.[key]?.[kind];
  return Number.isInteger(q) && q >= 0 ? q : DEFAULT_QUOTAS[key][kind];
}
export function cleanQuotas(input) {
  const out = {};
  for (const role of Object.keys(DEFAULT_QUOTAS)) {
    out[role] = {};
    for (const k of Object.keys(QUOTA_KINDS)) {
      const v = Number(input?.[role]?.[k]);
      out[role][k] = Number.isInteger(v) && v >= 0 && v <= 10_000 ? v : DEFAULT_QUOTAS[role][k];
    }
  }
  return out;
}

// ───────── הגדרות שבט ─────────
export const TRIBE_DEFAULTS = { name: "שבט מעוז", printColor: "#4b3b8f", contactName: "", contactPhone: "", contactEmail: "" };
export function cleanTribeSettings(v) {
  const s = (x, n) => String(x ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
  const color = /^#[0-9a-fA-F]{6}$/.test(String(v?.printColor ?? "")) ? v.printColor.toLowerCase() : null;
  const email = s(v?.contactEmail, 120);
  const phone = s(v?.contactPhone, 20);
  const errors = [];
  if (v?.printColor && !color) errors.push("צבע לא תקין (צריך ‎#RRGGBB)");
  if (email && !EMAIL_RE.test(email)) errors.push("מייל לא תקין");
  if (phone && !/^[+\d][\d\s-]{6,18}$/.test(phone)) errors.push("טלפון לא תקין");
  const name = s(v?.name, 60);
  if (v?.name !== undefined && name.length < 2) errors.push("צריך שם לשבט");
  return { errors, value: { name: name || TRIBE_DEFAULTS.name, printColor: color ?? TRIBE_DEFAULTS.printColor, contactName: s(v?.contactName, 60), contactPhone: phone, contactEmail: email } };
}

// ───────── תחזוקה מתוזמנת ─────────
export const NOTICE_HOURS = 72;
/** מצב חלון תחזוקה: before (הודעה מוקדמת), active (חוסם כתיבה), none */
export function maintenanceWindow(w, now = Date.now()) {
  if (!w?.startsAt || !w?.endsAt) return { state: "none" };
  const s = Date.parse(w.startsAt);
  const e = Date.parse(w.endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || e <= now) return { state: "none" };
  if (now >= s) return { state: "active", ...w };
  if (s - now <= NOTICE_HOURS * 3600_000) return { state: "before", ...w };
  return { state: "scheduled", ...w };
}

// ───────── יומן קריא ─────────
const AUDIT_HE = {
  "login.success": "כניסה",
  "login.fail": "כניסה נכשלה",
  "login.newdevice": "כניסה ממכשיר חדש",
  "login.locked": "חשבון ננעל",
  "login.2fa_fail": "קוד אימות שגוי",
  register: "הרשמה",
  "user.create": "יצירת משתמש",
  "user.update": "עדכון משתמש",
  "user.delete": "מחיקת משתמש",
  "users.import": "ייבוא משתמשים",
  "users.export": "ייצוא משתמשים",
  "invite.create": "יצירת הזמנה",
  "invite.revoke": "ביטול הזמנה",
  "password.changed": "שינוי סיסמה",
  "password.reset": "איפוס סיסמה",
  "activity.approve": "אישור פעולה",
  "activity.reject": "דחיית פעולה",
  "activity.update": "עריכת פעולה",
  "activity.merge": "איחוד פעולות",
  "announcement.add": "הודעה לשבט",
  "backup.create": "גיבוי",
  "backup.download": "הורדת גיבוי",
  maintenance: "מצב תחזוקה",
  "security.revoke_all": "ניתוק כל החיבורים",
  "t82.role": "שינוי תפקיד בשבט",
  "t82.suspend": "השעיית חשבון",
  "t82.unsuspend": "סיום השעיה",
  "t82.transfer": "העברת בעלות",
  "t82.bulk": "פעולה קבוצתית",
  "t82.import": "ייבוא משתמשים מ-CSV",
  "t82.request": "בקשת הרשאה",
  "t82.request.decide": "החלטה על בקשת הרשאה",
  "t82.lead.decide": "אישור או דחייה של רכז",
  "t82.quotas": "שינוי מכסות",
  "t82.quota.reset": "איפוס מכסה",
  "t82.tribe": "הגדרות שבט",
  "t82.maintenance": "תחזוקה מתוזמנת",
  "t82.review": "סקירת הרשאות",
};
export const auditLabel = (action) => AUDIT_HE[action] ?? null;
export const AUDIT_LABELS = AUDIT_HE;

/** בדיקת בקשת הרשאה */
export const REQUEST_KINDS = { role: "תפקיד", grades: "שכבות", quota: "מכסה" };
