"use client";

// רעיונות 188–200: תחנות, תוכנית גיבוי, ציון מוכנות, מתודות השבט, מדדי אדמין, השרת מתעורר, סיור מודרך ומשוב.
import { Gauge } from "./Depth3DPage";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fmtDate, storageSet } from "@/lib/api";
import { useAuth, useToast } from "./Providers";
import { Field, Modal } from "./ui";
import type { Snap } from "./WriteParts";
import { useUndo } from "./s87/useUndo";

const close = (onClose: () => void) => (
  <button type="button" className="btn" onClick={onClose}>
    סגירה
  </button>
);

/** 188: חישוב זמן לתחנות. */
export function StationsModal({ open, onClose, token, total, onInsert }: { open: boolean; onClose: () => void; token: string | null; total: number; onInsert: (t: string) => void }) {
  const toast = useToast();
  const [t, setT] = useState(total || 30);
  const [n, setN] = useState(4);
  const [tr, setTr] = useState(1);
  const [res, setRes] = useState<{ ok: boolean; reason?: string; text?: string; perStation?: number } | null>(null);
  useEffect(() => {
    if (open) {
      setT(total || 30);
      setRes(null);
    }
  }, [open, total]);
  const run = async () => {
    try {
      setRes(await api("/api/write/stations", { method: "POST", token, body: { total: t, stations: n, transition: tr } }));
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="חישוב זמן לתחנות" footer={close(onClose)}>
      <p className="hint">כמה דקות מגיעות לכל תחנה כשהקבוצות מתחלפות בסבבים.</p>
      <Field label="זמן כולל לפעילות (דקות)" htmlFor="st-t">
        <input id="st-t" type="number" min={5} max={480} value={t} onChange={(e) => setT(Number(e.target.value))} />
      </Field>
      <Field label="מספר תחנות" htmlFor="st-n">
        <input id="st-n" type="number" min={1} max={12} value={n} onChange={(e) => setN(Number(e.target.value))} />
      </Field>
      <Field label="דקות מעבר בין תחנות" htmlFor="st-tr">
        <input id="st-tr" type="number" min={0} max={10} value={tr} onChange={(e) => setTr(Number(e.target.value))} />
      </Field>
      <button type="button" className="btn btn-primary" onClick={run}>
        חישוב
      </button>
      {res && (
        <div role="status" aria-live="polite">
          {res.ok ? (
            <>
              <pre className="plain-pre">{res.text}</pre>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onInsert(res.text ?? "");
                  onClose();
                }}
              >
                הכנסה לשלב הנוכחי
              </button>
            </>
          ) : (
            <p className="field-error">{res.reason}</p>
          )}
        </div>
      )}
    </Modal>
  );
}

const CONDS = [
  { id: "rain", label: "גשם" },
  { id: "heat", label: "חום" },
  { id: "room", label: "חדר קטן" },
  { id: "large", label: "קבוצה גדולה" },
];
/** 189: תוכנית גיבוי. */
export function BackupPlanModal({ open, onClose, token, snap, onAddStage }: { open: boolean; onClose: () => void; token: string | null; snap: Snap; onAddStage: (title: string, text: string) => void }) {
  const toast = useToast();
  const [cond, setCond] = useState("rain");
  const [plan, setPlan] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    setPlan(null);
    api<{ text: string }>("/api/write/backup-plan", { method: "POST", token, body: { ...snap, condition: cond } })
      .then(setPlan)
      .catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [open, cond, token]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title="תוכנית גיבוי" wide footer={close(onClose)}>
      <fieldset className="chips">
        <legend>מה יכול להשתבש?</legend>
        {CONDS.map((c) => (
          <label key={c.id} className="check">
            <input type="radio" name="bk-cond" checked={cond === c.id} onChange={() => setCond(c.id)} />
            <span>{c.label}</span>
          </label>
        ))}
      </fieldset>
      {plan && (
        <>
          <pre className="plain-pre">{plan.text}</pre>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onAddStage(`גיבוי: ${CONDS.find((c) => c.id === cond)?.label}`, plan.text);
              onClose();
            }}
          >
            הוספה כשלב חדש בסוף
          </button>
        </>
      )}
    </Modal>
  );
}

interface Readiness {
  score: number;
  label: string;
  items: { label: string; points: number; max: number; ok: boolean; hint: string }[];
}
/** 190: ציון מוכנות להעברה. */
export function ReadinessModal({ open, onClose, token, snap }: { open: boolean; onClose: () => void; token: string | null; snap: Snap }) {
  const [r, setR] = useState<Readiness | null>(null);
  useEffect(() => {
    if (!open) return;
    setR(null);
    api<Readiness>("/api/write/readiness", { method: "POST", token, body: snap })
      .then(setR)
      .catch(() => setR(null));
  }, [open, token]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title="מוכנות להעברה" footer={close(onClose)}>
      {!r ? (
        <p>בודק…</p>
      ) : (
        <>
          <p>
            <strong className="big-score">{r.score}</strong> מתוך 100 · {r.label}
          </p>
          <Gauge score={r.score} />
          <ul className="plain-list">
            {r.items.map((i) => (
              <li key={i.label}>
                <span>
                  {i.ok ? "✓" : "○"} {i.label} <span className="hint">({i.points}/{i.max})</span>
                  {i.hint && <span className="hint"> · {i.hint}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

interface TM {
  id: number;
  name: string;
  category: string;
  line: string;
  steps: string[];
  createdBy: string;
}
/** 192: מתודות שהאדמין הוסיף לשבט. */
export function TribeMethodsModal({ open, onClose, token, onInsert }: { open: boolean; onClose: () => void; token: string | null; onInsert: (t: string) => void }) {
  const [list, setList] = useState<TM[]>([]);
  useEffect(() => {
    if (open) api<TM[]>("/api/write/tribe-methods", { token }).then(setList).catch(() => setList([]));
  }, [open, token]);
  return (
    <Modal open={open} onClose={onClose} title="מתודות השבט" wide footer={close(onClose)}>
      {list.length === 0 ? (
        <p className="hint">עדיין לא נוספו מתודות שבטיות. אדמין יכול להוסיף אותן בלוח הניהול.</p>
      ) : (
        <ul className="plain-list">
          {list.map((m) => (
            <li key={m.id}>
              <span>
                <strong>{m.name}</strong> <span className="hint">· {m.createdBy}</span>
                <br />
                {m.line}
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  onInsert([m.name + ": " + m.line, ...m.steps.map((s, i) => `${i + 1}. ${s}`)].join("\n"));
                  onClose();
                }}
              >
                הכנסה לשלב<span className="sr-only">: {m.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** 191, 192, 193: כרטיס אדמין, מדדי העורך, מתודות השבט ומשוב. */
export function AdminWriteMetrics() {
  const { token } = useAuth();
  const toast = useToast();
  const [u, setU] = useState<Record<string, unknown> | null>(null);
  const [fb, setFb] = useState<{ feature: string; vote: number; comment: string; createdAt: string }[]>([]);
  const [ms, setMs] = useState<TM[]>([]);
  // שלב 87: מחיקה עם "ביטול"
  const undo = useUndo();
  const [goneM, setGoneM] = useState<number[]>([]);
  const [f, setF] = useState({ name: "", category: "game", line: "", steps: "" });
  const load = useCallback(() => {
    api<Record<string, unknown>>("/api/admin/write-usage", { token }).then(setU).catch(() => {});
    api<typeof fb>("/api/admin/feature-feedback", { token }).then(setFb).catch(() => {});
    api<TM[]>("/api/write/tribe-methods", { token }).then(setMs).catch(() => {});
  }, [token]);
  useEffect(load, [load]);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/admin/write-methods", { method: "POST", token, body: { name: f.name, category: f.category, line: f.line, steps: f.steps.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 6) } });
      setF({ name: "", category: "game", line: "", steps: "" });
      toast("המתודה נוספה");
      load();
    } catch (er) {
      toast(errorMessage(er), { kind: "error" });
    }
  };
  const stats: [string, string][] = [
    ["מסמכים", "docs"],
    ["כותבים", "writers"],
    ["פעילים ב-30 יום", "active30"],
    ["מסמכים ב-7 ימים", "created7"],
    ["ממוצע שלבים", "avgStages"],
    ["ממוצע מילים", "avgWords"],
    ["קישורי שיתוף", "shares"],
    ["הערות", "comments"],
  ];
  const top = (u?.topMethods as { name: string; count: number }[] | undefined) ?? [];
  return (
    <section className="card" aria-labelledby="awm-title">
      <h2 id="awm-title" className="section-title">
        מדדי עורך הכתיבה
      </h2>
      {u && (
        <dl className="stat-grid">
          {stats.map(([l, k]) => (
            <div key={k}>
              <dt>{l}</dt>
              <dd>{String(u[k] ?? 0)}</dd>
            </div>
          ))}
        </dl>
      )}
      {top.length > 0 && (
        <p>
          מתודות נפוצות: {top.map((m) => `${m.name} (${m.count})`).join(", ")}
        </p>
      )}
      <h3 className="subtitle">משוב על תכונות</h3>
      {fb.length === 0 ? (
        <p className="hint">עדיין אין הערות.</p>
      ) : (
        <ul className="plain-list">
          {fb.slice(0, 10).map((x, i) => (
            <li key={i}>
              <span>
                {x.vote > 0 ? "👍" : "👎"} <strong>{x.feature}</strong>: {x.comment} <span className="hint">{fmtDate(x.createdAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="subtitle">מתודות השבט</h3>
      <ul className="plain-list">
        {ms.filter((m) => !goneM.includes(m.id)).map((m) => (
          <li key={m.id}>
            <span>
              <strong>{m.name}</strong> · {m.line}
            </span>
            <button
              type="button"
              className="btn btn-small"
              onClick={() =>
                undo({
                  message: `המתודה "${m.name}" נמחקה`,
                  hide: () => setGoneM((g) => [...g, m.id]),
                  restore: () => setGoneM((g) => g.filter((x) => x !== m.id)),
                  commit: () => api(`/api/admin/write-methods/${m.id}`, { method: "DELETE", token }).then(() => load()),
                })
              }
            >
              מחיקה<span className="sr-only">: {m.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <Field label="שם המתודה" htmlFor="tm-name">
          <input id="tm-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={40} />
        </Field>
        <Field label="סוג" htmlFor="tm-cat">
          <select id="tm-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="game">משחק</option>
            <option value="talk">שיחה</option>
            <option value="take">פעולה אישית</option>
          </select>
        </Field>
        <Field label="תיאור בשורה אחת" htmlFor="tm-line">
          <input id="tm-line" value={f.line} onChange={(e) => setF({ ...f, line: e.target.value })} required minLength={5} maxLength={400} />
        </Field>
        <Field label="שלבים (שורה לכל שלב, לא חובה)" htmlFor="tm-steps">
          <textarea id="tm-steps" rows={3} value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} />
        </Field>
        <button className="btn btn-primary" type="submit">
          הוספת מתודה לשבט
        </button>
      </form>
    </section>
  );
}

export { ServerWake } from "./p89/ServerWake"; // שלב 89: בקובץ נפרד

import { LATEST_VERSION } from "./p89/Small";
export { LATEST_VERSION };
export { NewBadge } from "./p89/Small";
const SEEN = "scout.whatsnew.seen";

/** 199: משוב קצר על תכונה. */
export function FeatureFeedback({ feature, label }: { feature: string; label: string }) {
  const { token } = useAuth();
  const toast = useToast();
  const [done, setDone] = useState(false);
  const [comment, setComment] = useState("");
  const send = async (vote: 1 | -1) => {
    try {
      await api("/api/feedback/feature", { method: "POST", token, body: { feature, vote, comment } });
      setDone(true);
      toast("תודה על המשוב");
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (done) return <p className="hint">תודה, המשוב על "{label}" נשלח.</p>;
  return (
    <div className="feature-fb">
      <span>עזר לך? {label}</span>
      <input aria-label={`הערה קצרה על ${label} (לא חובה)`} value={comment} maxLength={300} onChange={(e) => setComment(e.target.value)} placeholder="הערה קצרה, לא חובה" />
      <button type="button" className="btn btn-small" onClick={() => send(1)}>
        👍<span className="sr-only"> עזר</span>
      </button>
      <button type="button" className="btn btn-small" onClick={() => send(-1)}>
        👎<span className="sr-only"> לא עזר</span>
      </button>
    </div>
  );
}

const STEPS: Record<string, { t: string; d: string }[]> = {
  home: [
    { t: "שלוש פעולות עיקריות", d: "למעלה: יצירת פעולה חכמה, כתיבת פעולה משלך, או חיפוש במאגר. כל שאר הכלים מקופלים תחת 'כל הכלים'." },
    { t: "לשוניות", d: "מתחת: 'יצירת פעולה' למילוי הפרטים, 'השראה והצעות' לרעיונות, ו'השבוע שלי והודעות' לתזכורות והודעות מהשבט." },
    { t: "מה חדש", d: "בקישור 'מה חדש באתר' בתחתית אפשר לראות שדרוגים ולהגיב עליהם בלייק או דיסלייק." },
  ],
  write: [
    { t: "שלבים", d: "הפעולה בנויה משלבים: פתיחה, גוף, שיא וסיכום. מוסיפים ומסדרים אותם בכפתורים שמעל." },
    { t: "הצעות", d: "הכפתורים 'הצעות מתודה' ו'מה חסר' מציעים רעיונות לפי הכתוב. אין כאן בינה מלאכותית אלא כללים קבועים." },
    { t: "שמירה", d: "המסמך נשמר אוטומטית. מחיקה עוברת לסל המחזור ל-30 יום." },
    { t: "מוכנות", d: "'מוכנות להעברה' נותן ציון ואומר מה עוד חסר לפני הפעולה." },
  ],
};
/** 200: סיור מודרך (טקסט בלבד, בלי סרטון). */
export function TourButton({ kind }: { kind: "home" | "write" }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const steps = STEPS[kind];
  const s = steps[i];
  return (
    <>
      <button
        type="button"
        className="btn btn-small"
        onClick={() => {
          setI(0);
          setOpen(true);
        }}
      >
        סיור קצר באתר
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`סיור קצר (${i + 1} מתוך ${steps.length})`}
        footer={
          <>
            <button type="button" className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>
              הקודם
            </button>
            {i < steps.length - 1 ? (
              <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)}>
                הבא
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
                סיום
              </button>
            )}
          </>
        }
      >
        <h3>{s.t}</h3>
        <p>{s.d}</p>
      </Modal>
    </>
  );
}

/**
 * שלב 149: רשימת השינויים שמדריך רואה ב"מה חדש". הגרסה הראשונה (החדשה ביותר) שווה ל-LATEST_VERSION ב-p89/Small.tsx.
 * כל מזהה (id) ייחודי באתר כולו, באותיות קטנות לועזיות, ספרות ומקף בלבד (השרת מקבל כך משוב על תכונה), ופתיחת הטקסט היא שם התכונה,
 * כי 30 התווים הראשונים משמשים כשם התכונה בשאלת "עזר לך?". כל מספר בטקסט נבדק מול הקוד בבדיקות (stage149.test.js).
 */
export const WHATS_NEW: { v: number; title: string; items: { id: string; text: string }[] }[] = [
  {
    v: 150,
    title: "שלב 150: אזהרות בטיחות מדויקות יותר ודף קצר יותר",
    items: [
      { id: "safety150", text: "אזהרות בטיחות מדויקות יותר: הסורק בעמוד הפעולה ובעורך הכתיבה מזהה עכשיו סיכון לפי מילה שלמה. המילים מראש, מסורת, חוזרים והרצפה כבר לא מפעילות אזהרות על אש, כלי חד, זרים וריצה, ולכן אזהרה שנשארת היא כנראה אמיתית. אזהרות על מדורה, נרות, ריצה או מסור נשארו" },
      { id: "whatsnew150", text: "דף 'מה חדש' קצר יותר: שתי הגרסאות האחרונות פתוחות, והגרסאות הישנות נפתחות בלחיצה על הכותרת שלהן" },
    ],
  },
  {
    v: 148,
    title: "שלבים 135 עד 148: ערכות מוכנות, חודש בלחיצה, חיפוש לפי משפט ו'נבדקה בשטח'",
    items: [
      { id: "kits141", text: "ערכות מוכנות (/kits): 12 סדרות של חמש או שש פעולות לפי נושא ושכבה, כמו פותחים שנה, חגי תשרי, חנוכה, מחנה וסוף שנה. שומרים כאוסף, או משבצים ביומן אחת לשבוע או אחת לשבועיים, עם תצוגה מקדימה לפני השמירה. ערכת הכיס של רבע שעה נשמרת כאוסף בלבד" },
      { id: "month142", text: "בנו לי חודש (בתכנון תקופתי): בוחרים כיתה, כמה מפגשים (2 עד 8) ותאריך, והאתר מרכיב חודש מהמאגר: פותח בערך, בונה לשיא ומכניס את החג שחל באותו שבוע. אפשר להחליף כל פעולה, לבקש תכנון אחר ולשבץ הכול ביומן. צריך להתחבר" },
      { id: "search143", text: "חיפוש במאגר לפי משפט: כותבים 'פעולה על אחריות לכיתה ז' או 'משחקי היכרות ל-20 דקות', והאתר מבין לבד כיתה ומשך. התוצאות מסודרות לפי התאמה, כתיב מלא או חסר לא משנה, ואם יש שגיאת הקלדה מוצעת הצעת תיקון" },
      { id: "time135", text: "כמה זמן יש לך?: בספרייה כפתורי טווח (עד 20 דקות, עד 30, 30 עד 45, 45 עד 60, שעה ויותר ומסע של 90 דקות ומעלה) שמציגים רק פעולות שנכנסות בזמן שנשאר" },
      { id: "field145", text: "נבדקה בשטח: פעולה שהופעלה לפחות שלוש פעמים על ידי שני מדריכים לפחות, בלי סימנים שהיא לא עובדת, מקבלת תג. בספרייה אפשר לבחור 'נבדקו בשטח בלבד' או למיין לפי 'הכי נבדקו בשטח'. היומן שלכם נשאר פרטי: יוצאים רק מספרים מצטברים, בלי שמות" },
      { id: "quicklog145", text: "רישום בלחיצה אחת: בתזכורת 'הפעלתם את ...?' (ביומן, ובדף הבית בלשונית 'השבוע שלי והודעות') לוחצים 'הרבה', 'בינוני' או 'מעט', וההפעלה נרשמת ביומן ההפעלות. זה עובד גם בלי קליטה ונשלח כשהיא חוזרת. הפירוט המלא נשאר ב'לתיעוד מלא'" },
      { id: "quarter135", text: "פעולות של רבע שעה: 20 פעולות של 15 עד 30 דקות, לפתיחת ערב, למעבר בין פעולות או ליום גשום. הן גם בערכת הכיס 'רבע שעה'" },
      { id: "journeys137", text: "מסעות חווייתיים: 12 מסעות של 94 עד 136 דקות, כל אחד סביב עלילה אחת שמחברת בין התחנות, לערב שלם או לשבת פעילה. בכפתור 'מסע: 90 דקות ומעלה' בספרייה ובעמוד /topics/journeys" },
      { id: "holidays136", text: "פעולות למועדי השנה: 28 פעולות חדשות, ולכל חג מרכזי יש עכשיו שלוש פעולות מוכנות לפחות, מראש השנה ועד ט״ו באב. הן מופיעות ליד החג הקרוב ב'רעיונות לנושא' בדף הבית" },
      { id: "layers138", text: "שכבות שהיו דלילות: 31 פעולות חדשות, בעיקר לכיתות ג׳, י״א ו-י״ב, ועכשיו לכל כיתה מג׳ עד י״ב יש פעולה מכל אחד משבעת סוגי הפעולה. נוסף גם עמוד נושא לכיתה ג׳" },
      { id: "spell139", text: "בדיקת איות: כל הפעולות המוכנות נבדקו מול מילון עברי, ותוקנו שגיאות כתיב ב-12 פעולות" },
      { id: "gen140", text: "כתיבה עם AI לפי דוגמה: כשה-AI כותב פעולה חדשה, הוא מקבל עד שתי פעולות מוצלחות מהמאגר כדוגמה לרמת הפירוט ולהערות הבטיחות. הדוגמאות לא נשמרות בפעולה והתוכן שלהן לא מועתק" },
      { id: "speed146", text: "מהירות: עמודי הנושאים, 'פעולות דומות' וחיפוש פעולה לפי שם נטענים מהר יותר, ודף הבית שולח פחות בקשות לשרת" },
      { id: "a11y148", text: "נגישות: בדקנו את כל המצבים הפתוחים באתר. אחרי סגירת חלון המיקוד חוזר לכפתור שפתח אותו, שדה לא תקין בטופס מסומן לקורא המסך והמיקוד עובר אליו, ובצירוף 'בהיר' ו'ניגודיות גבוהה' הטקסט כבר לא צהוב על רקע לבן" },
      { id: "admin144", text: "למנהלי האתר: בלוח הבקרה כרטיס 'בריאות התוכן' (ציון איכות, פעולות חלשות לפי תחום, חללים, כפילויות ו'מה השטח אומר') וכרטיס 'מצב הנתונים' עם תרגיל שחזור שבועי של הגיבוי" },
    ],
  },
  {
    v: 134,
    title: "שלבים 97 עד 134: צוותים, מאגר פעולות מוכנות, חקירת נושא ולוח הורים",
    items: [
      { id: "team97", text: "צוותי עבודה (/teams): פותחים צוות, מזמינים מדריכים בקוד שפג אחרי 72 שעות ונותנים תפקיד: צופה, עורך או מנהל. פעולה נשלחת לאישור המנהל, ואפשר להזכיר חבר צוות עם @ ושם המשתמש" },
      { id: "ready123", text: "מאגר פעולות מוכנות: 100 פעולות בחמישה שלבים מכל הסוגים (פתיחה, ערך, תוכן, שיא, חברה, סיכום ושטח), ועוד 8 לחורף וחנוכה ו-27 לחגי תשרי, לשכבות צעירות ובוגרות ולנושאים חדשים" },
      { id: "research115", text: "חקירת הנושא: לפני שהפעולה נכתבת האתר מביא תקציר מוויקיפדיה בעברית, רק אם הערך באמת קשור לנושא, ומוסיף קישור חיפוש לסרטוני יוטיוב. פעולה חווייתית מתחלקת לחלקים ממוספרים (עד 8) עם זמן וציוד, והסרטונים מופיעים כאריחים" },
      { id: "voice104", text: "ניסוח שפונה אליכם: טקסטי השיטות נכתבו מחדש כך שאומרים למדריך מה לומר ומה לעשות, ופעולת חירום נכתבת על ידי ה-AI כשהוא זמין. בלי נושא הוא בוחר נושא צופי שמתאים לשכבה" },
      { id: "parents134", text: "לוח הורים: קישור סודי לצפייה בלבד שאפשר לשלוח בקבוצת ההורים. הם רואים מתי ואיפה הפעולות של השבוע, בלי שמות חניכים, בלי שם המדריך ובלי ציוד או הערות. יוצרים ביומן, בלשונית 'הגדרות'. הקישור תקף 60 יום ואפשר לבטל אותו בכל רגע" },
      { id: "design125", text: "עיצוב חדש: דף הבית 'מחנה לילה', רקע חי עם כוכבים וגחליליות (בתצוגה בהירה: בועות) ו-100 שדרוגים קטנים, כמו פס התקדמות בגלילה וקונפטי בסיום יצירת פעולה. מי שמעדיף פחות תנועה מקבל רקע נייח" },
    ],
  },
  {
    v: 96,
    title: "שלבים 86 עד 96: אבטחה, פרטיות, תפעול ועזרה",
    items: [
      { id: "help96", text: "כפתור ? בתחתית המסך: הסבר קצר על העמוד שבו אתם נמצאים, עם הקראה ושאלה 'האם זה עזר?'" },
      { id: "tour96", text: "סיור של דקה לחשבון חדש. אפשר להפעיל אותו שוב מעמוד העזרה" },
      { id: "topics95", text: "פעולות לפי נושא: גשם, בלי ציוד, קצרות, אנרגטיות וכל כיתה" },
      { id: "privacy92", text: "מפת נתונים, 'הפרטיות שלי' והסכמות הורים לצילום, מצב פרטיות מוגבר ומחיקת חשבון עם 30 יום לחרטה" },
      { id: "sec91", text: "אפשרות להתחבר בעוגייה מאובטחת, אישור מחדש בסיסמה לפעולות רגישות וחובת אימות דו-שלבי לאדמינים (באישור האדמין)" },
      { id: "qr95", text: "קוד QR להדפסה לשבט בכתובת /qr" },
    ],
  },
  {
    v: 59,
    title: "שלב 59: עיצוב אחיד בכל האתר",
    items: [
      { id: "ui-all", text: "העיצוב החדש בכל עמוד: מעטפת כהה, משטח עבודה בהיר עם כרטיסים עגולים, וגוון כתום-ענבר במקום הסגול הישן" },
      { id: "ui-shell", text: "סרגל הזכוכית המתקפל מימין והדוק הצף למטה בכל העמודים. בטלפון הסרגל נפתח מהדוק" },
      { id: "ui-panel", text: "בהגדרות מראה אפשר לבחור את משטח התוכן (בהיר או כהה), ערכת צבעים (כתום, כחול, ירוק, אדום), ותצוגה בהירה, כהה או בניגודיות גבוהה" },
      { id: "ui-login", text: "גם /account משתמש בנשר ובחוט המשיכה, עם לשונית כניסה והרשמה. מי שמעדיף פחות תנועה מקבל את הטופס פתוח מיד" },
      { id: "forms", text: "תוקן עיצוב שדות הטפסים בספרייה ובמקומות נוספים (שני עיצובים התנגשו בשם אחד)" },
      { id: "security-59", text: "העלאת קבצים בלי התחברות מוגבלת ל-400KB (עם התחברות עד 3MB)" },
    ],
  },
  {
    v: 58,
    title: "שלב 58: עיצוב חדש ומרכז וואטסאפ",
    items: [
      { id: "shell-sidebar", text: "סרגל צד מזכוכית שמתקפל, דוק צף ו\"הגדרות מראה\" עם סקירת שינויים לפני שמירה (אופציונלי, כבוי כברירת מחדל באתר הרגיל)" },
      { id: "dashboard", text: "\"הלוח שלי\": ארבעה כרטיסי מדדים, הפעולה הקרובה, תזכורות, לוח שנה ואירועי צוות במקום אחד" },
      { id: "lamp-login", text: "דף כניסה חדש עם הנשר ומשיכת חוט שמדליקה את הטופס (/login). הכניסה הרגילה ב-/account נשארת" },
      { id: "wa-center", text: "מרכז וואטסאפ למנהל הראשי: תור שליחה, תיבת הודעות, תבניות, כללים אוטומטיים, אישורי הגעה ויומן" },
      { id: "wa-safety", text: "הגנות: קצב אנושי, מכסות, שעות שקט ושבת, עצירה אוטומטית. שליחה לחניכים (קטינים) רק ידנית ועם אישור, והבוט לא מוסר עליהם מידע" },
      { id: "wa-bridge", text: "גשר למחשב (wa-bridge) שמחבר את וואטסאפ ווב לאתר. ההפעלה דורשת מחשב ו-Chrome, ויש סיכון חסימה לפי תנאי השימוש של וואטסאפ" },
      { id: "security-58", text: "הקשחת אבטחה: הגנה מפצצות כיווץ בהעלאות, מגבלות יצירה אנונימית ובדיקות הרשאות לאזור הוואטסאפ" },
    ],
  },
  {
    v: 57,
    title: "שלב 57: עוזר שיחות ותוסף למחשב",
    items: [
      { id: "chat-analyze", text: "העלאת שיחה עם חניך או עם השכבה (ייצוא וואטסאפ): מה מחכה לתשובה, מצב רוח, מי מתרחק, ומה כדאי לעשות" },
      { id: "chat-safety", text: "זיהוי סימני מצוקה והצקות, עם הנחיות פעולה, קווי סיוע ובלי תגובות אוטומטיות במצבים כאלה" },
      { id: "chat-reply", text: "ניסוח תגובות לפי הכוונה, בדיקת תגובה לפני שליחה, הודעות מוכנות לשכבה ופתיחת שיחה עם חניך שנעלם" },
      { id: "chat-privacy", text: "פרטיות: השיחה לא נשמרת, שמות הופכים ל'חניך א'', ומה ששומרים הוא סיכום בלי טקסט ל-30 יום" },
      { id: "chat-ext", text: "תוסף לכרום ולאדג' שמסתיר שמות במחשב שלכם לפני שהוא שולח, ולא שולח הודעות בשמכם" },
    ],
  },
  {
    v: 56,
    title: "שלב 56: סטודיו סיפור אישי וכתיבה אנושית",
    items: [
      { id: "story-build", text: "סיפור אישי בארבעה חלקים (מצב, רגע שבירה, רגש, לקח), עם שלוש הצעות לפתיחה וארבע לסיום" },
      { id: "story-voice", text: "ליטוש הקול: ניקוי תמלול, עברית מדוברת או רשמית, ניקוי קלישאות, הוראות במה ובדיקת הקראה" },
      { id: "story-score", text: "מדד חום ואנושיות עם הסבר מה לשפר, ו'המילים שלי' שמסמן אם הסיפור נשמע כמוכם" },
      { id: "story-memories", text: "ספריית זיכרונות וציטוטי חניכים בעילום שם, עם חסימה אוטומטית של פרטים מזהים" },
      { id: "story-activity", text: "כפתור 'הסיפור שלי' בעמוד הפעולה: פתיחה וסיום אישיים או הסיפור כולו, עם גרסה לחזרה" },
    ],
  },
  {
    v: 54,
    title: "שלב 54: חמישה כוכבים באמינות, בנוחות ובגילוי",
    items: [
      { id: "smart-search", text: "חיפוש חכם: נרדפות, כתיב מלא וחסר, תיקון שגיאות הקלדה וחיפוש בקול" },
      { id: "coverage", text: "מפת כיסוי: אילו ערכים וכיתות חסרים במאגר, ומה כדאי לכתוב הבא" },
      { id: "reactions", text: "תגובות אימוג'י על פעולות, וחותמת 'נבדקה על ידי הצוות'" },
      { id: "cost", text: "אומדן עלות לפעולה לפי רשימת הציוד, עם רשימת מחירים אישית" },
      { id: "recent", text: "המשיכו מאיפה שעצרתם: פעולות שנצפו לאחרונה" },
      { id: "comfy", text: "קריאה נוחה, סרגל קריאה, תוכן עניינים והתקדמות קריאה, וחיסכון בנתונים" },
      { id: "share", text: "שיתוף מהטלפון לאתר: פעולה שקיבלתם בוואטסאפ מתפרקת לשלבים. וגם קיצורים באייקון האפליקציה" },
      { id: "stay", text: "אזהרה לפני שההתחברות פוקעת, וסנכרון התחברות והתנתקות בין לשוניות" },
      { id: "status", text: "דף 'מצב האתר' פתוח לכולם" },
      { id: "lab", text: "מעבדת סגנון ופירוק בעורך: מנתחת איך אתם כותבים ועוזרת לכתוב באותו סגנון" },
    ],
  },
  {
    v: 28,
    title: "גרסה 28: סדר בדף הבית וכלים לעורך",
    items: [
      { id: "home-tabs", text: "דף בית מסודר: שלוש פעולות עיקריות ולשוניות במקום עמוד ארוך" },
      { id: "stations", text: "חישוב זמן לתחנות בעורך" },
      { id: "backup-plan", text: "תוכנית גיבוי לגשם, חום, חדר קטן וקבוצה גדולה" },
      { id: "readiness", text: "ציון מוכנות להעברה" },
      { id: "tribe-methods", text: "מתודות השבט שמנוהלות על ידי האדמין" },
      { id: "word-import", text: "ייבוא קובץ Word ישן לעורך" },
    ],
  },
  {
    v: 27,
    title: "גרסה 27: עורך הכתיבה",
    items: [
      { id: "trash", text: "סל מחזור ל-30 יום" },
      { id: "backup", text: "גיבוי ידני של הטיוטות" },
      { id: "shares", text: "קישורי שיתוף והערות" },
    ],
  },
];

/** שלב 150: שתי הגרסאות האחרונות פתוחות. הישנות מקופלות מתחת לכותרת, כדי שהדף לא יהיה ארוך (69 פריטים עם משוב לכל אחד). */
export const OPEN_VERSIONS = 2;

/** 198 + 199. */
export function WhatsNewPage() {
  useEffect(() => storageSet(SEEN, String(LATEST_VERSION)), []);
  return (
    <div>
      {WHATS_NEW.map((r, i) => {
        const list = (
          <ul className="plain-list">
            {r.items.map((it) => (
              <li key={it.id}>
                <div>
                  <p>{it.text}</p>
                  <FeatureFeedback feature={it.id} label={it.text.slice(0, 30)} />
                </div>
              </li>
            ))}
          </ul>
        );
        if (i < OPEN_VERSIONS) {
          return (
            <section key={r.v} className="card" aria-labelledby={`wn-${r.v}`}>
              <h2 id={`wn-${r.v}`} className="section-title">
                {r.title}
              </h2>
              {list}
            </section>
          );
        }
        return (
          <details key={r.v} className="card whats-old">
            <summary>
              <h2 id={`wn-${r.v}`} className="section-title">
                {r.title}
              </h2>
            </summary>
            {list}
          </details>
        );
      })}
    </div>
  );
}
