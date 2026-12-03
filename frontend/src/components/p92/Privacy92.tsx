"use client";
// שלב 92: פרטיות, הורים וציות. מפת נתונים, העדפות פרטיות, ייצוא ומחיקה, הסכמות הורים לצילום,
// תצוגה של מה שנשלח ל-AI, בדיקת שמות וטלפונים של קטינים, והגדרות שמירה לאדמין.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fmtDate } from "@/lib/api";
import { NO_NAMES_KEY, NO_TELEMETRY_KEY, getDownload, readFlag, writeFlag } from "@/lib/p92";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";

interface MapRow {
  area: string;
  table: string;
  what: string;
  why: string;
  days: number | string | null;
  who: string;
  sensitive: boolean;
}
interface Vendor {
  name: string;
  role: string;
  gets: string;
  optional: boolean;
}
interface DataMap {
  version: string;
  map: MapRow[];
  vendors: Vendor[];
  retention: { ipShortenDays: number; staleDraftDays: number; guestDays: number };
}
const daysText = (d: MapRow["days"]) => (d === null ? "עד שמוחקים" : d === 0 ? "לא נשמר" : typeof d === "number" ? `${d} ימים` : d);

/** מפת הנתונים וספקי החוץ (בעמוד הפרטיות) */
export function DataMapView() {
  const [d, setD] = useState<DataMap | null>(null);
  useEffect(() => {
    api<DataMap>("/api/p92/data-map")
      .then(setD)
      .catch(() => {});
  }, []);
  if (!d) return null;
  return (
    <>
      <section className="card glass" aria-labelledby="dm-title">
        <h2 id="dm-title" className="section-title">
          מפת הנתונים: מה נשמר, איפה, כמה זמן ומי רואה
        </h2>
        <p className="hint">
          גרסה {d.version}. כתובות IP ביומן הכניסות מקוצרות אחרי {d.retention.ipShortenDays} ימים. שורה מסומנת ב-★ היא מידע רגיש (ילדים, קשר, מיקום).
        </p>
        <div className="p92-table-wrap" role="region" aria-label="טבלת מפת הנתונים" tabIndex={0}>
          <table className="p92-table">
            <caption className="sr-only">מפת הנתונים של האתר</caption>
            <thead>
              <tr>
                <th scope="col">מה</th>
                <th scope="col">פרטים</th>
                <th scope="col">למה</th>
                <th scope="col">כמה זמן</th>
                <th scope="col">מי רואה</th>
              </tr>
            </thead>
            <tbody>
              {d.map.map((r) => (
                <tr key={r.table}>
                  <th scope="row">
                    {r.sensitive && <span aria-label="מידע רגיש">★ </span>}
                    {r.area}
                  </th>
                  <td>{r.what}</td>
                  <td>{r.why}</td>
                  <td>{daysText(r.days)}</td>
                  <td>{r.who}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card glass" aria-labelledby="vend-title">
        <h2 id="vend-title" className="section-title">
          ספקים חיצוניים ומה נשלח לכל אחד
        </h2>
        <ul className="p92-vendors">
          {d.vendors.map((v) => (
            <li key={v.name}>
              <strong>{v.name}</strong> ({v.role}){v.optional ? ", רק אם הופעל" : ""}: {v.gets}
            </li>
          ))}
        </ul>
      </section>
      <AiPreview />
    </>
  );
}

/** "מה נשלח לספק החיצוני": מדביקים טקסט ורואים אותו אחרי ההסתרה */
export function AiPreview() {
  const [text, setText] = useState("");
  const [out, setOut] = useState<{ sent: { text: string } | null; note: string } | null>(null);
  const { token } = useAuth();
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      setOut(await api("/api/p92/ai-preview", { method: "POST", token, body: { text } }));
    } catch (x) {
      setOut({ sent: null, note: errorMessage(x) });
    }
  };
  return (
    <section className="card glass" aria-labelledby="aip-title">
      <h2 id="aip-title" className="section-title">
        מה נשלח לספק ה-AI
      </h2>
      <form onSubmit={run}>
        <Field label="הדביקו טקסט לבדיקה" htmlFor="aip-text" hint="הטקסט לא נשמר ולא נשלח לשום ספק. רק מוצג אחרי ההסתרה">
          <textarea id="aip-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} />
        </Field>
        <button type="submit" className="btn">
          הצגת הטקסט המנוקה
        </button>
      </form>
      {out && (
        <div className="p92-out" aria-live="polite">
          <p className="hint">{out.note}</p>
          {out.sent !== null && <pre className="p92-pre">{out.sent.text}</pre>}
        </div>
      )}
    </section>
  );
}

interface Me {
  strict: boolean;
  noTelemetry: boolean;
  deleteAfter: string | null;
  consents: { kind: string; version: string; at: string }[];
  currentVersions: { terms: string; privacy: string };
}

/** העדפות הפרטיות שלי, ייצוא כל המידע ומחיקת חשבון (באזור האישי) */
export function MyPrivacy() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [me, setMe] = useState<Me | null>(null);
  const [noNames, setNoNames] = useState(false);
  const [pw, setPw] = useState("");
  const [word, setWord] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api<Me>("/api/p92/me", { token })
      .then((m) => {
        setMe(m);
        writeFlag(NO_TELEMETRY_KEY, m.noTelemetry || m.strict);
      })
      .catch(() => {});
  }, [token]);
  useEffect(() => {
    load();
    setNoNames(readFlag(NO_NAMES_KEY));
  }, [load]);
  if (!me) return null;
  const set = async (patch: { strict?: boolean; noTelemetry?: boolean }) => {
    try {
      await api("/api/p92/me", { method: "PUT", token, body: patch });
      toast("נשמר", { kind: "success" });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const exportAll = () => getDownload("/api/p92/me/export", token, `my-data-${new Date().toISOString().slice(0, 10)}.json`).catch((x) => toast(errorMessage(x), { kind: "error" }));
  const askDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const r = await api<{ message: string }>("/api/p92/me/delete", { method: "POST", token, body: { password: pw, confirm: word } });
      toast(r.message, { kind: "info" });
      setPw("");
      setWord("");
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  };
  const cancelDelete = async () => {
    try {
      await api("/api/p92/me/delete/cancel", { method: "POST", token });
      toast("בקשת המחיקה בוטלה", { kind: "success" });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const last = (k: string) => me.consents.find((c) => c.kind === k);
  return (
    <section className="card glass" aria-labelledby="myp-title">
      <h2 id="myp-title" className="section-title">
        הפרטיות שלי
      </h2>
      <label className="s91-row">
        <input type="checkbox" checked={me.strict} onChange={(e) => void set({ strict: e.target.checked })} />
        <span>
          <strong>מצב פרטיות מוגבר:</strong> בלי ספקי AI חיצוניים ובלי מדדי ביצועים. ההצעות ייווצרו רק מהמאגר ומהכלים שבאתר.
        </span>
      </label>
      <label className="s91-row">
        <input type="checkbox" checked={me.noTelemetry} onChange={(e) => void set({ noTelemetry: e.target.checked })} />
        <span>לא לשלוח מדדי מהירות ודיווחי שגיאות (נאסף: זמן טעינה, תזוזות במסך, הודעת שגיאה ועמוד. בלי פרטים אישיים)</span>
      </label>
      <label className="s91-row">
        <input
          type="checkbox"
          checked={noNames}
          onChange={(e) => {
            setNoNames(e.target.checked);
            writeFlag(NO_NAMES_KEY, e.target.checked);
            document.documentElement.toggleAttribute("data-no-names", e.target.checked);
          }}
        />
        <span>מצב &quot;בלי שמות&quot; במכשיר הזה: בהצהרות ובהסכמות מוצגים ומודפסים ראשי תיבות בלבד</span>
      </label>
      <p className="hint">
        הסכמה לתנאים: {last("terms") ? `גרסה ${last("terms")?.version}, ${fmtDate(last("terms")?.at ?? "")}` : `גרסה נוכחית ${me.currentVersions.terms}`}. מדיניות פרטיות: גרסה {me.currentVersions.privacy}.
      </p>
      <div className="actions">
        <button type="button" className="btn" onClick={exportAll}>
          הורדת כל המידע שלי (JSON)
        </button>
        <a className="btn ghost" href="/privacy#dm-title">
          מפת הנתונים
        </a>
      </div>
      {user?.role !== "ADMIN" &&
        (me.deleteAfter ? (
          <div className="p92-del" role="status">
            <p>
              החשבון יימחק לגמרי ב-<strong>{fmtDate(me.deleteAfter)}</strong>. פעולות שפרסמתם יישארו במאגר בלי השם שלכם.
            </p>
            <button type="button" className="btn" onClick={cancelDelete}>
              ביטול המחיקה
            </button>
          </div>
        ) : (
          <details className="p92-del">
            <summary>מחיקת החשבון</summary>
            <p className="hint">מומלץ להוריד קודם את כל המידע. המחיקה המלאה מתבצעת אחרי 30 יום, ועד אז אפשר לבטל.</p>
            <form onSubmit={askDelete} noValidate>
              <Field label='כתבו "מחיקה" לאישור' htmlFor="p92-word">
                <input id="p92-word" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
              </Field>
              <Field label="סיסמה" htmlFor="p92-pw" error={err}>
                <input id="p92-pw" type="password" dir="ltr" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              </Field>
              <button type="submit" className="btn btn-danger">
                בקשת מחיקה
              </button>
            </form>
          </details>
        ))}
    </section>
  );
}

interface Photo {
  id: number;
  childAlias: string;
  parentName: string;
  answer: "yes" | "no" | "internal";
  scope: string;
  signedOn: string;
  expiresOn: string;
}
const ANSWER: Record<Photo["answer"], string> = { yes: "מסכים/ה", no: "לא מסכים/ה", internal: "רק לשימוש פנימי בשבט" };
export const initials = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0] + "'")
    .join(" ");

/** הסכמות הורים לצילום: טופס הסכמה להדפסה ורשימה אצל המדריך */
export function PhotoConsents() {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<Photo[] | null>(null);
  const [f, setF] = useState({ childAlias: "", parentName: "", answer: "yes" as Photo["answer"], scope: "", signedOn: new Date().toISOString().slice(0, 10) });
  const [noNames, setNoNames] = useState(false);
  const load = useCallback(() => {
    api<Photo[]>("/api/p92/photo-consents", { token })
      .then(setList)
      .catch(() => setList([]));
  }, [token]);
  useEffect(() => {
    load();
    setNoNames(readFlag(NO_NAMES_KEY));
  }, [load]);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/p92/photo-consents", { method: "POST", token, body: { ...f, scope: f.scope || undefined } });
      setF({ ...f, childAlias: "", parentName: "" });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const del = async (id: number) => {
    try {
      await api(`/api/p92/photo-consents/${id}`, { method: "DELETE", token });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const show = (s: string) => (noNames ? initials(s) : s);
  return (
    <section className="card glass" aria-labelledby="pc-title">
      <h2 id="pc-title" className="section-title">
        הסכמות הורים לצילום
      </h2>
      <p className="hint">
        רושמים כינוי לילד (לא שם מלא) ואת תשובת ההורה מהטופס החתום. הרשומה נמחקת אוטומטית אחרי שנה. <button type="button" className="link-btn" onClick={() => {
            const h = document.documentElement;
            h.classList.add("p92-printing");
            window.addEventListener("afterprint", () => h.classList.remove("p92-printing"), { once: true });
            window.print();
          }}>הדפסת טופס ריק להורים</button>
      </p>
      <form className="p92-form" onSubmit={add}>
        <Field label="כינוי הילד/ה" htmlFor="pc-child">
          <input id="pc-child" value={f.childAlias} maxLength={30} onChange={(e) => setF({ ...f, childAlias: e.target.value })} />
        </Field>
        <Field label="שם ההורה" htmlFor="pc-parent">
          <input id="pc-parent" value={f.parentName} maxLength={40} onChange={(e) => setF({ ...f, parentName: e.target.value })} />
        </Field>
        <Field label="תשובה" htmlFor="pc-ans">
          <select id="pc-ans" value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value as Photo["answer"] })}>
            {Object.entries(ANSWER).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="תאריך חתימה" htmlFor="pc-date">
          <input id="pc-date" type="date" dir="ltr" value={f.signedOn} onChange={(e) => setF({ ...f, signedOn: e.target.value })} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={!f.childAlias.trim() || f.parentName.trim().length < 2}>
          הוספה
        </button>
      </form>
      {list && list.length > 0 && (
        <ul className="p92-list">
          {list.map((p) => (
            <li key={p.id}>
              <span>
                <strong>{show(p.childAlias)}</strong> · {show(p.parentName)} · {ANSWER[p.answer]} · עד {fmtDate(p.expiresOn)}
              </span>
              <button type="button" className="btn btn-small ghost" onClick={() => void del(p.id)} aria-label={`מחיקת ההסכמה של ${show(p.childAlias)}`}>
                מחיקה
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="p92-print" aria-hidden="true">
        <h2>הסכמת הורים לצילום בפעולות התנועה</h2>
        <p>שם הילד/ה: ____________ &nbsp; שם ההורה: ____________ &nbsp; טלפון: ____________</p>
        <p>☐ מסכים/ה לצילום ולפרסום ברשתות של השבט &nbsp; ☐ רק לשימוש פנימי בשבט &nbsp; ☐ לא מסכים/ה</p>
        <p>ההסכמה תקפה לשנה ואפשר לבטל אותה בכל עת מול המדריך/ה. תאריך: ________ &nbsp; חתימה: ____________</p>
      </div>
    </section>
  );
}

/** בדיקת טקסט לשמות וטלפונים של קטינים (התראה, לא חסימה) */
export async function scanMinors(text: string, token: string | null): Promise<{ kind: string; text: string }[]> {
  try {
    return (await api<{ findings: { kind: string; text: string }[] }>("/api/p92/scan", { method: "POST", token, body: { text } })).findings;
  } catch {
    return [];
  }
}

/** מדיניות שמירה (אדמין) */
export function AdminP92() {
  const { token } = useAuth();
  const toast = useToast();
  const [s, setS] = useState<DataMap["retention"] | null>(null);
  useEffect(() => {
    api<DataMap["retention"]>("/api/admin/p92", { token })
      .then(setS)
      .catch(() => {});
  }, [token]);
  if (!s) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setS(await api("/api/admin/p92", { method: "PUT", token, body: s }));
      toast("מדיניות השמירה נשמרה", { kind: "success" });
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const n = (k: keyof DataMap["retention"]) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) || 0 });
  return (
    <section className="card glass" aria-labelledby="p92a-title">
      <h2 id="p92a-title" className="section-title">
        מדיניות שמירת מידע
      </h2>
      <p className="hint">ההחלטות כאן שלכם. ברירות המחדל לא מוחקות תוכן של משתמשים בלי שביקשו. מידע רפואי ותמונות ילדים: להחליט מול היועץ המשפטי של התנועה.</p>
      <form className="assist-settings" onSubmit={save} noValidate>
        <Field label="קיצור כתובות IP ביומן הכניסות אחרי (ימים)" htmlFor="p92-ip">
          <input id="p92-ip" type="number" min={1} max={90} dir="ltr" value={s.ipShortenDays} onChange={n("ipShortenDays")} />
        </Field>
        <Field label="מחיקת טיוטות עוזר שלא נגעו בהן (ימים, 0 = לא מוחקים)" htmlFor="p92-draft">
          <input id="p92-draft" type="number" min={0} max={3650} dir="ltr" value={s.staleDraftDays} onChange={n("staleDraftDays")} />
        </Field>
        <Field label="שמירת נתוני אורחים (ימים)" htmlFor="p92-guest">
          <input id="p92-guest" type="number" min={1} max={365} dir="ltr" value={s.guestDays} onChange={n("guestDays")} />
        </Field>
        <button type="submit" className="btn btn-primary">
          שמירה
        </button>
      </form>
    </section>
  );
}
