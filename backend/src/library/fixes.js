// שלב 139: תיקוני איות בפעולות הזרע שכבר קיימות במאגר החי.
// ensureLibrary מוסיף רק פעולות שחסרות (לפי שם), ולכן תיקון בקוד לא מגיע לפעולה שכבר נשמרה. כל תיקון כאן הוא
// החלפה מדויקת של טקסט בפעולת זרע, לפי שם הפעולה. אם מישהו כבר ערך את הטקסט, הנוסח הישן לא נמצא ולא משנים
// כלום, ולכן אפשר להריץ שוב ושוב בלי נזק. הקוד של הפעולות כבר מכיל את הנוסח המתוקן (למאגר חדש).
// שמות השיטות (למשל "משחק הדמייה") הם מפתחות קבועים של המערכת ולכן לא משנים אותם כאן.
export const TEXT_FIXES = [
  { title: "יושרה כשאף אחד לא רואה", from: "שיילך איתו", to: "שילך איתו" },
  { title: "חריצות והתמדה", from: "יעד קטן להשבוע", to: "יעד קטן לשבוע" },
  { title: "סיכום חג", from: "חידון זכרון", to: "חידון זיכרון" },
  { title: "החנוכייה של הקבוצה", from: "מי שהתנחש", to: "מי שניחש" },
  { title: "שיח מכבד: מתווכחים ולא נפגעים", from: "נושאים נייטרליים", to: "נושאים ניטרליים" },
  { title: 'ט"ו בשבט: נוטעים ומטפחים', from: 'שבט"ו בשבט', to: 'שט"ו בשבט' },
  { title: "יא': ערב משחקים בין שולחנות", from: "או הלעגה", to: "או לעג" },
  { title: "יא': ארוחת שבט בשטח", from: "גזיות או פתילייות", to: "גזיות או פתיליות" },
  { title: "יום הזיכרון: להקשיב לסיפור", from: "לשיגרה", to: "לשגרה" },
  { title: "פסח: יוצאים מהמקום הצר", from: "החדר ל'מצרים' צפופה:", to: "החדר לשניים וקוראים לחלק הצפוף 'מצרים':" },
  { title: "שבועות: רות ונעמי", from: "שיבולות נייר", to: "שיבולי נייר" },
  { title: "ועדת קבלה לצופה חדש", from: "והותיקים עונים", to: "והוותיקים עונים" },
];

/** מחיל את התיקונים על פעולות זרע שקיימות במאגר. מחזיר כמה פעולות עודכנו. */
export function applyTextFixes(db, fixes = TEXT_FIXES) {
  const find = db.prepare("SELECT id, stages_json, equipment, safety_notes, conclusion_note FROM activities WHERE title = ? AND is_seed = 1");
  const save = db.prepare("UPDATE activities SET stages_json = ?, equipment = ?, safety_notes = ?, conclusion_note = ?, updated_at = ? WHERE id = ?");
  let changed = 0;
  for (const { title, from, to } of fixes) {
    for (const row of find.all(title)) {
      let stages;
      try {
        stages = JSON.parse(row.stages_json);
      } catch {
        continue;
      }
      let hit = false;
      const swap = (s) => {
        if (typeof s !== "string" || !s.includes(from)) return s;
        hit = true;
        return s.split(from).join(to);
      };
      for (const st of stages) st.content = swap(st.content);
      const equipment = swap(row.equipment);
      const safety = swap(row.safety_notes);
      const conclusion = swap(row.conclusion_note);
      if (!hit) continue;
      save.run(JSON.stringify(stages), equipment, safety, conclusion, new Date().toISOString(), row.id);
      changed += 1;
    }
  }
  return changed;
}
