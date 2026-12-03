// מאמת מבנה ICS לפי RFC 5545, משותף לבדיקות שלב 76.
import assert from "node:assert/strict";

// ───────────────────────── מאמת מבנה ICS (RFC 5545) ─────────────────────────
/** בודק את מה שקלנדרים מחמירים בו: CRLF בלבד, שורות עד 75 בתים, קינון נכון, מאפיינים חובה, ו-TZID שמוגדר בקובץ. מחזיר את האירועים המפורקים. */
export function checkIcs(ics) {
  assert.ok(ics.endsWith("\r\n"), "הקובץ מסתיים ב-CRLF");
  assert.ok(!/(^|[^\r])\n/.test(ics), "אין שורה שמסתיימת ב-LF בלבד");
  const raw = ics.slice(0, -2).split("\r\n");
  for (const l of raw) assert.ok(Buffer.byteLength(l, "utf8") <= 75, `שורה ארוכה מ-75 בתים: ${l.slice(0, 40)}`);
  // פריסת שורות מקופלות: שורה שמתחילה ברווח או בטאב ממשיכה את הקודמת
  const lines = [];
  for (const l of raw) {
    if (/^[ \t]/.test(l)) {
      assert.ok(lines.length, "קיפול בלי שורה קודמת");
      lines[lines.length - 1] += l.slice(1);
    } else lines.push(l);
  }
  const stack = [];
  const events = [];
  const zones = new Set();
  let cur = null;
  const usedTz = new Set();
  for (const l of lines) {
    assert.ok(/^[A-Za-z0-9-]+(;[^:]*)?:/.test(l), `שורת תוכן לא תקינה: ${l.slice(0, 40)}`);
    const name = l.slice(0, l.search(/[;:]/)).toUpperCase();
    const value = l.slice(l.indexOf(":") + 1);
    if (name === "BEGIN") {
      stack.push(value);
      if (value === "VEVENT") cur = { props: [], alarms: [] };
      if (value === "VALARM") cur.alarms.push([]);
    } else if (name === "END") {
      assert.equal(stack.pop(), value, `END:${value} לא תואם`);
      if (value === "VEVENT") {
        events.push(cur);
        cur = null;
      }
    } else {
      const top = stack[stack.length - 1];
      if (top === "VALARM") cur.alarms[cur.alarms.length - 1].push([name, value, l]);
      else if (top === "VEVENT") cur.props.push([name, value, l]);
      else if (top === "VTIMEZONE" && name === "TZID") zones.add(value);
      const tz = /;TZID=([^;:]+)/.exec(l);
      if (tz) usedTz.add(tz[1]);
    }
  }
  assert.equal(stack.length, 0, "BEGIN/END לא מאוזנים");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines.at(-1), "END:VCALENDAR");
  assert.ok(lines.includes("VERSION:2.0"));
  assert.ok(lines.some((l) => l.startsWith("PRODID:")));
  for (const z of usedTz) assert.ok(zones.has(z), `TZID=${z} בלי VTIMEZONE מתאים`);
  const uids = new Set();
  const out = [];
  for (const ev of events) {
    const get = (n) => ev.props.find((p) => p[0] === n);
    const uid = get("UID")?.[1];
    assert.ok(uid, "חסר UID");
    assert.ok(!uids.has(uid), `UID כפול: ${uid}`);
    uids.add(uid);
    assert.match(get("DTSTAMP")?.[1] ?? "", /^\d{8}T\d{6}Z$/, "DTSTAMP חייב להיות UTC");
    const s = get("DTSTART");
    const e = get("DTEND");
    assert.ok(s && e, "חסר DTSTART או DTEND");
    const dateOnly = /VALUE=DATE/.test(s[2]);
    assert.equal(dateOnly, /VALUE=DATE/.test(e[2]), "DTSTART ו-DTEND באותו סוג");
    assert.match(s[1], dateOnly ? /^\d{8}$/ : /^\d{8}T\d{6}$/);
    assert.ok(e[1] > s[1], "DTEND אחרי DTSTART");
    assert.ok(get("SUMMARY"));
    for (const al of ev.alarms) {
      const n = al.map((a) => a[0]);
      assert.ok(n.includes("ACTION") && n.includes("TRIGGER") && n.includes("DESCRIPTION"), "VALARM חסר מאפיין");
      assert.match(al.find((a) => a[0] === "TRIGGER")[1], /^-?P(\d+D)?(T(\d+H)?(\d+M)?)?$/);
    }
    out.push({ uid, start: s[1], end: e[1], startLine: s[2], summary: get("SUMMARY")[1], location: get("LOCATION")?.[1], description: get("DESCRIPTION")?.[1], alarms: ev.alarms.length });
  }
  return out;
}
export const unesc = (t) => t.replace(/\\n/g, "\n").replace(/\\([;,\\])/g, "$1");

