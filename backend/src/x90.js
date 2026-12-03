// שלב 90: אינטגרציות וייצוא. פונקציות טהורות (בלי מסד ובלי HTTP), כדי שאפשר לבדוק כל פורמט לבד:
// Markdown וטקסט פשוט, טקסט מעוצב למייל ולטלגרם, ייבוא הדבקה מ-Google Docs, קישורי "הוסף ליומן",
// vCard, ניקוי HTML להטמעה, וחתימת HMAC ל-Webhooks.
import crypto from "node:crypto";

const RLM = "\u200F"; // סימן כיוון מימין לשמאל: שורה שמתחילה במספר או באנגלית נשארת מיושרת לימין
const rtl = (s) => (/^[\s\d([{"'A-Za-z]/.test(s) ? RLM + s : s);
const lines = (s) =>
  String(s ?? "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
/** תווים שמשנים משמעות ב-Markdown, מוגנים בלוכסן */
export const mdEscape = (s) => String(s ?? "").replace(/([\\`*_[\]#|>])/g, "\\$1");

/* ───────────── Markdown וטקסט פשוט ───────────── */

/** פעולה כ-Markdown. כותרת ראשית, פרטים כרשימה, ולכל שלב כותרת משנה עם הזמן והתוכן. */
export function activityMarkdown(a, { origin = "" } = {}) {
  const out = [`# ${mdEscape(a.title)}`, ""];
  const meta = [
    ["שכבה", a.ageGroup],
    ["משך", a.durationMin ? `${a.durationMin} דקות` : ""],
    ["גודל קבוצה", a.groupSize ? String(a.groupSize) : ""],
    ["ערך מוביל", a.leadingValue],
    ["ציוד", a.equipment],
    ["בטיחות ורגישות", a.safetyNotes],
  ].filter(([, v]) => v);
  for (const [k, v] of meta) out.push(`- **${k}:** ${rtl(mdEscape(v))}`);
  out.push("", "## מבנה הפעולה", "");
  for (const s of a.stages ?? []) {
    out.push(`### ${mdEscape(s.name)} (${s.minutes} דקות)`, "");
    if (s.layer) out.push(`*${mdEscape(s.layer)}*`, "");
    for (const l of lines(s.content)) out.push(/^[-•*]\s/.test(l) ? `- ${rtl(mdEscape(l.replace(/^[-•*]\s+/, "")))}` : rtl(mdEscape(l)));
    out.push("");
  }
  if (a.conclusionNote) out.push("## סיכום", "", ...lines(a.conclusionNote).map((l) => rtl(mdEscape(l))), "");
  if (origin && a.id) out.push(`---`, `הפעולה באתר: ${origin}/library/${a.id}`, "");
  return out.join("\n");
}

/** פעולה כטקסט פשוט: בלי סימני עיצוב, עם קווי הפרדה */
export function activityText(a, { origin = "" } = {}) {
  const out = [a.title, "=".repeat(Math.min(40, [...a.title].length)), ""];
  if (a.ageGroup) out.push(`שכבה: ${a.ageGroup}`);
  if (a.durationMin) out.push(`משך: ${a.durationMin} דקות`);
  if (a.leadingValue) out.push(`ערך מוביל: ${a.leadingValue}`);
  if (a.equipment) out.push(`ציוד: ${a.equipment}`);
  if (a.safetyNotes) out.push(`בטיחות ורגישות: ${a.safetyNotes}`);
  out.push("");
  (a.stages ?? []).forEach((s, i) => {
    out.push(`${RLM}${i + 1}. ${s.name} (${s.minutes} דקות)`);
    for (const l of lines(s.content)) out.push(`   ${rtl(l)}`);
    out.push("");
  });
  if (a.conclusionNote) out.push("סיכום:", ...lines(a.conclusionNote).map(rtl), "");
  if (origin && a.id) out.push(`${origin}/library/${a.id}`);
  return out.join("\n").trim() + "\n";
}

/** מ-Markdown שהאתר יצר (או דומה לו) בחזרה לפעולה: כותרת, שלבים עם זמנים, ותוכן. לבדיקות הלוך-חזור ולייבוא. */
export function markdownToActivity(md) {
  const unesc = (s) => s.replace(/\\([\\`*_[\]#|>])/g, "$1").replace(/\u200F/g, "");
  const a = { title: "", stages: [], meta: {} };
  let cur = null;
  let section = "";
  for (const raw of String(md ?? "").split(/\r?\n/)) {
    const l = raw.trim();
    let m;
    if ((m = /^#\s+(.+)$/.exec(l))) a.title = unesc(m[1]).trim();
    else if ((m = /^##\s+(.+)$/.exec(l))) {
      section = unesc(m[1]).trim();
      cur = null;
    } else if ((m = /^###\s+(.+?)(?:\s*\((\d{1,3})\s*דקות\))?$/.exec(l))) {
      cur = { name: unesc(m[1]).trim(), minutes: m[2] ? Number(m[2]) : 10, layer: "", content: "" };
      a.stages.push(cur);
    } else if ((m = /^-\s+\*\*(.+?):\*\*\s*(.*)$/.exec(l)) && !cur) a.meta[unesc(m[1])] = unesc(m[2]).trim();
    else if (cur && (m = /^\*(.+)\*$/.exec(l)) && !cur.content) cur.layer = unesc(m[1]);
    else if (cur && l && l !== "---") cur.content += (cur.content ? "\n" : "") + (l.startsWith("- ") ? "- " + unesc(l.slice(2)) : unesc(l));
    else if (section === "סיכום" && l && l !== "---") a.conclusion = ((a.conclusion ?? "") + "\n" + unesc(l)).trim();
  }
  return a;
}

/* ───────────── שיתוף כטקסט מעוצב ───────────── */

/** טלגרם (MarkdownV2): כל תו מיוחד חייב לוכסן */
export const tgEscape = (s) => String(s ?? "").replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, "\\$1");

export function shareText(a, fmt = "email", { origin = "" } = {}) {
  const link = origin && a.id ? `${origin}/library/${a.id}` : "";
  const stages = (a.stages ?? []).map((s, i) => ({ i: i + 1, name: s.name, minutes: s.minutes }));
  if (fmt === "telegram") {
    const out = [`*${tgEscape(a.title)}*`, tgEscape(`${a.ageGroup ?? ""} · ${a.durationMin ?? ""} דקות`), ""];
    for (const s of stages) out.push(tgEscape(`${RLM}${s.i}. ${s.name} (${s.minutes} דק')`));
    if (a.equipment) out.push("", `_${tgEscape("ציוד: " + a.equipment)}_`);
    if (link) out.push("", tgEscape(link));
    return out.join("\n");
  }
  // מייל: נושא וגוף טקסט, שנפתחים ב-mailto בלי HTML
  const body = [`שלום,`, "", `מצרף/ת פעולה: ${a.title}`, `${a.ageGroup ?? ""}, ${a.durationMin ?? ""} דקות. ערך מוביל: ${a.leadingValue ?? ""}`, "", "השלבים:"];
  for (const s of stages) body.push(`${RLM}${s.i}. ${s.name} (${s.minutes} דקות)`);
  if (a.equipment) body.push("", `ציוד: ${a.equipment}`);
  if (link) body.push("", `לפעולה המלאה: ${link}`);
  body.push("", "בברכה,");
  return { subject: `פעולה: ${a.title}`, body: body.join("\n") };
}

/* ───────────── ייבוא הדבקה מ-Google Docs ───────────── */

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const text = (html) =>
  decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/[ \t\u00a0]+/g, " ")
    .trim();

/**
 * HTML שמודבק מ-Google Docs (או מ-Word) → בלוקים: כותרות (h1–h6, או פסקה מודגשת קצרה), פסקאות ופריטי רשימה.
 * אין כאן DOM: מסירים סקריפטים וסגנונות, ועוברים על התגיות לפי הסדר. גודל מקסימלי 300KB.
 */
export function parsePastedHtml(html) {
  const src = String(html ?? "")
    .slice(0, 300_000)
    .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const blocks = [];
  const re = /<(h[1-6]|p|li|div)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(src))) {
    const tag = m[1].toLowerCase();
    const inner = m[3];
    if (tag === "div" && /<(p|li|h[1-6]|div)\b/i.test(inner)) {
      re.lastIndex = m.index + m[0].indexOf(">") + 1; // נכנסים פנימה
      continue;
    }
    const t = text(inner);
    if (!t) continue;
    if (/^h[1-6]$/.test(tag)) blocks.push({ type: "heading", level: Number(tag[1]), text: t });
    else if (tag === "li") blocks.push({ type: "item", ordered: /<ol\b[^>]*>(?:(?!<\/ol>)[\s\S])*$/i.test(src.slice(0, m.index)), text: t });
    else {
      // Google Docs מסמן כותרת "ידנית" כפסקה מודגשת קצרה
      const bold = /font-weight:\s*(700|bold)/i.test(m[2] + inner) || /^<(b|strong)\b/i.test(inner.trim());
      blocks.push(bold && t.length <= 60 && !/[.!?]$/.test(t) ? { type: "heading", level: 3, text: t } : { type: "para", text: t });
    }
  }
  // בלי תגיות בכלל (הדבקה של טקסט): כל שורה פסקה, ושורה שמתחילה ב- או • פריט
  if (!blocks.length && src.trim())
    for (const l of lines(text(src))) blocks.push(/^[-•*]\s/.test(l) ? { type: "item", ordered: false, text: l.replace(/^[-•*]\s+/, "") } : { type: "para", text: l });
  return blocks;
}

/** בלוקים → פעולה: הכותרת הראשונה היא השם, וכל כותרת אחריה פותחת שלב. זמן נלקח מ"(15 דקות)" אם כתוב. */
export function blocksToActivity(blocks) {
  const a = { title: "", stages: [], intro: "" };
  let cur = null;
  for (const b of blocks) {
    if (b.type === "heading" && !a.title) a.title = b.text;
    else if (b.type === "heading") {
      const mm = /\((\d{1,3})\s*(?:דק|דקות|min)/.exec(b.text);
      cur = { name: b.text.replace(/\s*\(\d{1,3}\s*(?:דק'?|דקות|min)[^)]*\)\s*$/, "").trim(), minutes: mm ? Number(mm[1]) : 10, layer: "", content: "" };
      a.stages.push(cur);
    } else {
      const line = b.type === "item" ? `- ${b.text}` : b.text;
      if (cur) cur.content += (cur.content ? "\n" : "") + line;
      else a.intro += (a.intro ? "\n" : "") + line;
    }
  }
  return a;
}

/* ───────────── יומן ───────────── */

/** קישור "הוסף ליומן Google" לאירוע אחד (בלי חשבון ובלי API), ולצידו קישור ICS לאפל ולאאוטלוק */
export function googleCalendarUrl({ title, date, time, durationMin = 60, details = "", location = "" }) {
  const d = date.replace(/-/g, "");
  let dates;
  if (time) {
    const [h, mi] = time.split(":").map(Number);
    const end = new Date(Date.UTC(2000, 0, 1, h, mi + durationMin));
    const endDay = end.getUTCDate() > 1;
    const endDate = endDay ? new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "") : d;
    dates = `${d}T${time.replace(":", "")}00/${endDate}T${String(end.getUTCHours()).padStart(2, "0")}${String(end.getUTCMinutes()).padStart(2, "0")}00`;
  } else {
    const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
    dates = `${d}/${next}`;
  }
  const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates, ctz: "Asia/Jerusalem", details, location });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/* ───────────── vCard ───────────── */

const vEsc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** אנשי קשר לחירום (הורה של כל חניך) כ-vCard 3.0. רק שם, טלפון ושם הילד. בלי כתובת ובלי מידע רפואי. */
export function vcards(rows, { note = "" } = {}) {
  return (
    rows
      .map((r) =>
        [
          "BEGIN:VCARD",
          "VERSION:3.0",
          `FN:${vEsc(`${r.parentName} (${r.childName})`)}`,
          `N:${vEsc(r.parentName)};;;;`,
          `TEL;TYPE=CELL:${String(r.phone).replace(/[^\d+]/g, "")}`,
          r.pickupName ? `X-PICKUP:${vEsc(r.pickupName)}` : null,
          `NOTE:${vEsc([`הורה של ${r.childName}`, note].filter(Boolean).join(". "))}`,
          "END:VCARD",
        ]
          .filter(Boolean)
          .join("\r\n"),
      )
      .join("\r\n") + "\r\n"
  );
}

/* ───────────── הטמעה ───────────── */

const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** עמוד הטמעה לקריאה בלבד: HTML סטטי, בלי סקריפטים, בלי טפסים, ועם קישור לאתר המלא */
export function embedHtml(a, { origin = "" } = {}) {
  const stages = (a.stages ?? [])
    .map((s) => `<li><strong>${h(s.name)}</strong> <span class="m">(${h(s.minutes)} דקות)</span><div>${lines(s.content).map(h).join("<br>")}</div></li>`)
    .join("");
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${h(a.title)}</title>
<style>body{font-family:system-ui,Arial,sans-serif;margin:0;padding:16px;color:#14161c;background:#fff;line-height:1.6}h1{font-size:1.3rem;margin:0 0 4px}.meta{color:#4b5263;margin:0 0 12px}ol{padding-inline-start:1.2em}li{margin-bottom:10px}.m{color:#4b5263}a{color:#5b21b6}footer{margin-top:12px;font-size:.9rem}</style></head>
<body><article><h1>${h(a.title)}</h1><p class="meta">${h(a.ageGroup)} · ${h(a.durationMin)} דקות · ${h(a.leadingValue)}</p><ol>${stages}</ol></article>
<footer><a href="${h(origin)}/library/${a.id}" target="_blank" rel="noopener">לפעולה המלאה באתר שבט מעוז</a></footer></body></html>`;
}

/* ───────────── Webhooks ───────────── */

/** חתימה: HMAC-SHA256 על "<חותמת זמן>.<גוף>", בפורמט t=...,v1=... (כמו Stripe). המקבל בודק שהזמן קרוב ושהחתימה תואמת. */
export function signWebhook(secret, body, t = Math.floor(Date.now() / 1000)) {
  const v1 = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return { header: `t=${t},v1=${v1}`, t, v1 };
}
export function verifyWebhook(secret, body, header, { toleranceSec = 300, now = Math.floor(Date.now() / 1000) } = {}) {
  const m = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(String(header ?? ""));
  if (!m || Math.abs(now - Number(m[1])) > toleranceSec) return false;
  const exp = crypto.createHmac("sha256", secret).update(`${m[1]}.${body}`).digest();
  const got = Buffer.from(m[2], "hex");
  return got.length === exp.length && crypto.timingSafeEqual(got, exp);
}

/** כתובת Webhook מותרת: https בלבד, בלי כתובת IP פרטית או מקומית ובלי פורט חריג (הגנה מ-SSRF) */
export function webhookUrlOk(u) {
  let url;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  }
  if (host.includes(":")) return false; // IPv6 מפורש: לא מאפשרים (פשוט ובטוח)
  return true;
}
