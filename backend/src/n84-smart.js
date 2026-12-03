// שלב 84: הצינור של "מעוז חכם" מסביב לנשר הקיים (lux-eagle). הסדר:
//   1. הגנה מהזרקת פרומפט בטקסט שהודבק   2. סלנג וכתיב   3. שאלת המשך בשיחה ארוכה (תמצית במקום כל ההיסטוריה)
//   4. תשובה שצוות השבט כתב (סגירת פערים)   5. שאלה על הפעולה שבעמוד   6. "צריך פעולה ל..." → מחולל
//   7. מטמון AI לפי שאלה מנורמלת   8. הנשר עצמו (מקומי, או עם AI כשמותר)   9. אורך, שלוש שאלות המשך, מקורות ותווית "בלי AI".
// גם מונה שימוש יומי לכל משתמש והתראה לאדמין כשספק מתקרב לתקרה היומית שלו.
import { audit, nowIso } from "./db.js";
import { getActivity } from "./activities.js";
import { notifyAdmins } from "./notify.js";
import { getSet, putSet } from "./ops.js";
import * as N from "./n84-core.js";
import { SITE_KB } from "./lux-eagle.js";
import { LOST_ANSWER, MEDICAL_ANSWER } from "./maoz-field.js";

const CACHE_DAYS = 7;
const parse = (s, fb) => {
  try {
    return JSON.parse(s) ?? fb;
  } catch {
    return fb;
  }
};
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const maskPII = (s) => String(s ?? "").replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[מייל]").replace(/\+?\d[\d\s().-]{6,}\d/g, "[מספר]");

export function createSmart({ db, eagle, today = () => new Date().toISOString().slice(0, 10) }) {
  const noAiSetting = () => getSet(db, "n84.noAi", "0") === "1";
  const alertPct = () => Math.min(0.99, Math.max(0.5, Number(getSet(db, "n84.alertPct", "0.8")) || 0.8));

  const count = (uid, kind) => {
    try {
      db.prepare(`INSERT INTO n84_usage (day, user_id, ${kind}) VALUES (?,?,1) ON CONFLICT(day, user_id) DO UPDATE SET ${kind} = ${kind} + 1`).run(today(), uid ?? 0);
    } catch {
      /* מונה הוא בונוס */
    }
  };
  /** תשובה של צוות השבט: התאמה מדויקת למפתח, או דמיון גבוה מספיק */
  const tribeAnswer = (key) => {
    if (!key) return null;
    const exact = db.prepare("SELECT * FROM n84_answers WHERE key = ? AND active = 1").get(key);
    if (exact) return exact;
    let best = null;
    let bs = 0;
    for (const r of db.prepare("SELECT * FROM n84_answers WHERE active = 1 LIMIT 500").all()) {
      const s = N.similarity(key, r.key);
      if (s > bs) {
        bs = s;
        best = r;
      }
    }
    return bs >= 0.75 ? best : null;
  };
  const alertNearCap = () => {
    const near = N.nearCap(eagle.router.status(), {}, alertPct());
    for (const p of near) {
      const k = `n84.alert.${today()}.${p.id}`;
      if (getSet(db, k, "") === "1") continue;
      putSet(db, k, "1");
      notifyAdmins(db, "ai", `ספק ה-AI ${p.id} השתמש היום ב-${p.pct}% מהמכסה היומית (${p.usedToday} מתוך ${p.rpd}). כשייגמר, מעוז יעבור לספק הבא או לתשובות מהמאגר.`, "/admin#maoz");
    }
  };

  /**
   * @param {{question:string, user:any, dna?:any, mode?:"auto"|"local", length?:"short"|"long", history?:{q:string,a?:string}[], pageActivityId?:number|null}} p
   */
  async function ask({ question, user, dna = null, mode = "auto", length = "long", history = [], pageActivityId = null }) {
    const uid = user?.id ?? 0;
    // 1. הזרקת פרומפט: המשפטים החשודים יוצאים, והשאר נענה כרגיל
    const inj = N.injectionScan(question);
    if (inj.flagged && inj.cleaned.replace(/[^\p{L}]/gu, "").length < 2) {
      count(uid, "local");
      return finish({ answer: "זה נראה כמו ניסיון לשנות את ההוראות שלי, ולכן לא אענה עליו. אני כאן לשאלות על הדרכה, פעולות ושימוש באתר.", links: [], cards: [], topic: "guard", source: "local" }, { q: question, guarded: true });
    }
    const q0 = inj.flagged ? inj.cleaned : question;
    // בטיחות לפני הכול: חניך חסר או פצוע מקבלים את הנוהל מיד, בלי חיפוש ובלי מודל
    const em = N.emergencyOf(q0);
    if (em) {
      count(uid, "local");
      return finish({ ...(em === "lost" ? LOST_ANSWER : MEDICAL_ANSWER), cards: [], topic: "emergency", source: "local" }, { q: q0 });
    }
    if (N.GREETING84.test(String(q0).trim())) {
      count(uid, "local");
      return finish(await eagle.ask({ question: "שלום", user, noAi: true }), { q: q0 });
    }
    // 2. סלנג וכתיב
    const it = N.interpret(q0);
    let qSearch = it.q;
    // 3. שאלת המשך: נשענת על השאלה האחרונה, והתמצית (לא כל השיחה) נשלחת למודל
    const hs = N.summarizeHistory(history);
    if (N.isFollowUp(q0) && hs.recent.length) qSearch = `${qSearch} ${hs.recent.at(-1).q}`.slice(0, 400);
    const contextNote = [hs.summary, hs.recent.length ? `שאלות אחרונות: ${hs.recent.map((x) => clip(x.q, 80)).join(" | ")}` : ""].filter(Boolean).join(". ");
    const key = N.normalizeQuestion(qSearch);
    const meta = { q: q0, it, guarded: inj.flagged, historySaved: hs.saved, key };

    // 4. תשובה שצוות השבט כתב
    const t = tribeAnswer(key);
    if (t) {
      db.prepare("UPDATE n84_answers SET hits = hits + 1 WHERE id = ?").run(t.id);
      count(uid, "local");
      return finish({ answer: t.answer, links: parse(t.links_json, []), cards: [], topic: "tribe", source: "local", tribeAnswer: true }, meta);
    }
    // 5. הפעולה שבעמוד
    if (pageActivityId && N.aboutPage(q0)) {
      const a = getActivity(db, Number(pageActivityId), { includeArchived: false });
      const visible = a && (a.status === "PUBLISHED" || a.status === "UNLISTED" || (user && a.ownerId === user.id));
      if (visible) {
        count(uid, "local");
        return finish({ answer: N.answerAboutActivity(a, q0), links: [{ label: "למצב במה", href: `/stage/${a.id}` }], cards: [], topic: "page", source: "local", pageActivity: { id: a.id, title: a.title } }, meta);
      }
    }
    // כינויים לדפי האתר
    const sid = N.siteAlias(qSearch);
    if (sid) {
      const e = SITE_KB.find((x) => x.id === sid);
      if (e) {
        count(uid, "local");
        return finish({ answer: e.a, links: e.links, cards: [], topic: e.id, source: "local" }, meta);
      }
    }
    const noAi = mode === "local" || noAiSetting();
    // 6. "צריך פעולה ל..." → מחולל, עם מה שכבר יש במאגר
    const need = N.needActivity(qSearch);
    if (need) {
      const found = await eagle.ask({ question: `יש לך פעולה על ${need.topic}`, user, noAi: true });
      const cards = found.topic === "find" ? (found.cards ?? []).slice(0, 3) : [];
      count(uid, "local");
      return finish(
        {
          answer: cards.length ? `אפשר ליצור פעולה חדשה על "${need.topic}" במחולל (הנושא כבר ממולא), או להתחיל ממשהו מוכן במאגר:` : `במאגר אין עדיין פעולה על "${need.topic}". במחולל הנושא כבר ממולא: בוחרים שכבה וזמן, ומקבלים פעולה בחמישה שלבים.`,
          links: [
            { label: `ליצירת פעולה על ${need.topic}`, href: `/?topic=${encodeURIComponent(need.topic)}` },
            { label: "לבקשות לפעולות", href: "/requests" },
          ],
          cards,
          topic: "generate",
          source: "local",
        },
        meta,
      );
    }
    // 7. מטמון AI לפי שאלה מנורמלת (רק בלי פרופיל קבוצה ובלי הקשר שיחה, כי אז התשובה אישית)
    const cacheable = !noAi && user && !dna?.ready && !contextNote && key.length >= 3;
    const ck = `${length === "short" ? "s" : "l"}:${key}`;
    if (cacheable) {
      const c = db.prepare("SELECT * FROM n84_cache WHERE key = ? AND created_at > ?").get(ck, new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString());
      if (c) {
        db.prepare("UPDATE n84_cache SET hits = hits + 1 WHERE key = ?").run(ck);
        const local = await eagle.ask({ question: qSearch, user, dna, noAi: true });
        count(uid, "cache");
        return finish({ ...local, answer: c.answer, source: "ai", provider: c.provider, cached: true }, meta);
      }
    }
    // 8. הנשר
    let r = await eagle.ask({ question: qSearch, user, dna, noAi, contextNote, long: length === "long" });
    // "יש לך משהו ל..." שלא נענה: מחפשים במאגר, כדי לקבל לפחות תשובה כנה ("לא מצאתי") עם דרך להמשיך
    const rest = /^יש לך (משהו|משחק|רעיון)? ?(ל|על |בנושא )?(.{2,40})$/.exec(qSearch.trim());
    if (r.topic === "none" && rest) r = await eagle.ask({ question: `חפש פעולה על ${rest[3]}`, user, dna, noAi, contextNote, long: length === "long" });
    if (r.source === "ai" && !r.cached) {
      count(uid, "ai");
      if (cacheable) {
        db.prepare("INSERT INTO n84_cache (key, answer, provider, created_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET answer = excluded.answer, provider = excluded.provider, created_at = excluded.created_at, hits = 0").run(ck, r.answer, r.provider ?? "", nowIso());
        const n = db.prepare("SELECT COUNT(*) AS c FROM n84_cache").get().c;
        if (n > 2000) db.prepare("DELETE FROM n84_cache WHERE key IN (SELECT key FROM n84_cache ORDER BY hits ASC, created_at ASC LIMIT ?)").run(n - 2000);
      }
      alertNearCap();
    } else count(uid, r.source === "ai" ? "cache" : "local");
    return finish({ ...r, noAi }, meta, length);
  }

  /** 9. עיצוב: אורך, שלוש שאלות המשך, מקורות, מה הובן, ותווית למצב בלי AI */
  function finish(r, meta, length = "long") {
    const out = { ...r };
    out.answer = N.shapeLength(r.answer, length);
    out.suggestions = N.followUps(r.topic, r.suggestions ?? [], meta.q);
    out.sources = N.sourcesOf(r);
    const understood = [r.understood, ...(meta.it?.slang ?? []).map((s) => `"${s.word}" = ${s.means}`), ...(meta.it?.spelling ?? []).map(([a, b]) => `${a} → ${b}`)].filter(Boolean);
    if (understood.length) out.understood = clip(understood.join(" · "), 200);
    if (meta.guarded) out.guarded = true;
    if (meta.historySaved) out.historySaved = meta.historySaved;
    if (out.source !== "ai") out.label = r.noAi || noAiSetting() ? "מצב בלי AI: התשובה מהמאגר המקומי של האתר" : "מהמאגר המקומי של האתר";
    delete out.noAi;
    delete out.tribeAnswer;
    delete out.pageActivity;
    return out;
  }

  /** אגודל: 👍/👎 לכל תשובה, אחד לכל מצביע (משתמש, או אורח לפי טביעה). 👎 שוב ושוב מכניס את השאלה לרשימת הפערים ומוחק תשובה שמורה. */
  function feedback({ q, topic, source, vote, voter }) {
    const text = clip(maskPII(q), 140);
    const key = N.normalizeQuestion(N.interpret(text).q);
    if (key.length < 2) return { ok: false };
    db.prepare("INSERT INTO n84_feedback (key, q, topic, source, vote, voter, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(key, voter) DO UPDATE SET vote = excluded.vote, created_at = excluded.created_at").run(key, text, String(topic ?? "").slice(0, 40), String(source ?? "").slice(0, 20), vote > 0 ? 1 : -1, voter, nowIso());
    const s = db.prepare("SELECT SUM(vote > 0) AS up, SUM(vote < 0) AS down FROM n84_feedback WHERE key = ?").get(key);
    let learned = "";
    if (vote < 0) {
      // למידה: תשובת AI שמורה שקיבלה 👎 נמחקת (בפעם הבאה תנוסח מחדש), והשאלה נכנסת לרשימת הפערים של האדמין
      if (db.prepare("DELETE FROM n84_cache WHERE key IN (?, ?)").run(`l:${key}`, `s:${key}`).changes) learned = "cache";
      if ((s.down ?? 0) >= 1 && (s.down ?? 0) >= (s.up ?? 0)) {
        const now = nowIso();
        db.prepare("INSERT INTO eagle_unanswered (key, q, count, first_at, last_at) VALUES (?,?,1,?,?) ON CONFLICT(key) DO UPDATE SET count = count + 1, last_at = excluded.last_at").run(`n84:${key}`, text, now, now);
        learned = learned ? "cache+gap" : "gap";
      }
    }
    return { ok: true, up: s.up ?? 0, down: s.down ?? 0, learned };
  }

  /** סגירת פער: אדמין כותב תשובה לשאלה (מהרשימה או חדשה). מעכשיו היא נענית מהתשובה הזו, לפני המאגר והמודל. */
  function saveAnswer({ q, answer, links = [], actor, gapId = null }) {
    const key = N.normalizeQuestion(N.interpret(q).q);
    if (key.length < 2) return { error: "השאלה קצרה מדי" };
    const now = nowIso();
    db.prepare("INSERT INTO n84_answers (key, q, answer, links_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET q = excluded.q, answer = excluded.answer, links_json = excluded.links_json, active = 1, updated_at = excluded.updated_at").run(key, clip(q, 200), answer, JSON.stringify(links), actor, now, now);
    if (gapId) db.prepare("DELETE FROM eagle_unanswered WHERE id = ?").run(gapId);
    db.prepare("DELETE FROM n84_cache WHERE key IN (?, ?)").run(`l:${key}`, `s:${key}`);
    audit(db, actor, "n84.answer.save", { key });
    return { key, id: db.prepare("SELECT id FROM n84_answers WHERE key = ?").get(key).id };
  }

  return { ask, feedback, saveAnswer, alertNearCap, noAi: noAiSetting };
}
