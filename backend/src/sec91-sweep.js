// שלב 91: ניקוי תקופתי. תפוגה מחייבת לכל קישורי השיתוף באותו כלל (ברירת מחדל 90 יום מהיצירה, בהגדרות),
// וניקוי אסימוני תוסף ישנים. רץ עם הניקוי הלילי של שלב 88, ובאדמין לפי בקשה.
const has = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);

/** כל קישור שיתוף שנוצר לפני יותר מ-maxDays ימים מבוטל, גם אם אין לו תאריך תפוגה משלו */
export function sweepShares(db, maxDays = 90, now = Date.now()) {
  const cut = new Date(now - maxDays * 86_400_000).toISOString();
  const at = new Date(now).toISOString();
  const out = {};
  const run = (name, sql, ...a) => {
    if (!has(db, name)) return;
    out[name] = db.prepare(sql).run(...a).changes;
  };
  run("cal_links", "UPDATE cal_links SET revoked_at = ? WHERE revoked_at IS NULL AND created_at < ?", at, cut);
  run("write_shares", "UPDATE write_shares SET expires_at = ? WHERE expires_at > ? AND created_at < ?", at, at, cut);
  if (has(db, "assist_drafts") && cols(db, "assist_drafts").includes("share_token")) {
    // טיוטת עוזר: הקישור נסגר (share_token מתאפס) אם עבר הזמן, או אם תפוגה שלו עברה
    run("assist_drafts", "UPDATE assist_drafts SET share_token = NULL WHERE share_token IS NOT NULL AND ((share_expires_at IS NOT NULL AND share_expires_at < ?) OR updated_at < ?)", at, cut);
  }
  run("c83_shares", "UPDATE c83_shares SET token = NULL WHERE token IS NOT NULL AND created_at < ?", cut);
  run("x90_links", "DELETE FROM x90_links WHERE created_at < ?", new Date(now - 365 * 86_400_000).toISOString());
  return out;
}

/** אסימוני תוסף: מבוטלים או שפג תוקפם לפני יותר מ-30 יום נמחקים; פעילים נשארים (עם תאריך שימוש אחרון) */
export function sweepExtTokens(db, now = Date.now()) {
  if (!has(db, "ext_tokens")) return 0;
  const cut = new Date(now - 30 * 86_400_000).toISOString();
  return db.prepare("DELETE FROM ext_tokens WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?").run(cut, cut).changes;
}
