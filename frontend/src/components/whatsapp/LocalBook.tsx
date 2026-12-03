"use client";

// מספרים מקומיים וקישורים קצרים (שלב 79).
// הורה "מקומי": באתר נשמר רק שם וכינוי אקראי, והמספר האמיתי נשאר בספר הטלפונים של הגשר (קובץ על המחשב שלכם).
// הדפדפן הזה מחזיק את המספרים כדי שתוכלו להוריד קובץ ספר עדכני. הם לא נשלחים לשרת של האתר.
import { useCallback, useEffect, useState } from "react";
import { Download, KeyRound, Link2, Trash2, UserPlus } from "lucide-react";
import { storageGet, storageSet } from "@/lib/api";
import { buildPhonebook, isLocalId, makeAlias, waIdFromPhone } from "@/lib/wa79";
import { AUDIENCE_LABEL, waApi, type Audience } from "@/lib/wa-api";
import { Alert, Field, rnd, useAct, useLoad } from "./wa-ui";

const KEY = "maoz.localbook.v1";
type Book = Record<string, string>;
const readBook = (): Book => {
  try {
    const v = JSON.parse(storageGet(KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Book) : {};
  } catch {
    return {};
  }
};
const mask = (waId: string) => `…${waId.replace(/@.*/, "").slice(-4)}`;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function LocalBook({ token, bridgeBook }: { token: string; bridgeBook: number | null | undefined }) {
  const api = waApi(token);
  const contacts = useLoad(() => api.contacts(), [token]);
  const { act, busy } = useAct();
  const [book, setBook] = useState<Book>({});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [aud, setAud] = useState<Audience>("parents");
  const [err, setErr] = useState("");
  useEffect(() => setBook(readBook()), []);
  const save = useCallback((b: Book) => { setBook(b); storageSet(KEY, JSON.stringify(b)); }, []);

  const locals = (contacts.data ?? []).filter((c) => isLocalId(c.waId));
  const known = locals.filter((c) => book[c.waId]).length;
  const missing = locals.length - known;

  const add = async () => {
    setErr("");
    const waId = waIdFromPhone(phone);
    if (!name.trim()) return setErr("כתבו שם.");
    if (!waId) return setErr("מספר הטלפון לא תקין. דוגמה: 052-1234567");
    if (Object.values(book).includes(waId)) return setErr("המספר הזה כבר קיים אצלכם בספר המקומי.");
    const alias = makeAlias(rnd());
    const r = await act(() => api.addContact({ kind: "person", name: name.trim(), localId: alias, audience: aud }), "ההורה נוסף. המספר נשמר רק בדפדפן הזה.");
    if (!r) return;
    save({ ...book, [alias]: waId });
    setName("");
    setPhone("");
    void contacts.reload();
  };
  const remove = async (id: number, alias: string) => {
    if (!(await act(() => api.deleteContact(id), "איש הקשר נמחק."))) return;
    const { [alias]: _gone, ...rest } = book;
    void _gone;
    save(rest);
    void contacts.reload();
  };
  const entries = Object.fromEntries(Object.entries(book).filter(([k]) => locals.some((c) => c.waId === k)));

  return (
    <section className="wa-card" aria-label="מספרים מקומיים">
      <h2><KeyRound size={22} aria-hidden="true" style={{ verticalAlign: "-4px", marginInlineEnd: 8 }} />מספרי הורים שנשארים אצלכם</h2>
      <p className="wa-muted">באתר נשמר רק השם וכינוי אקראי. המספר האמיתי נמצא בקובץ <b dir="ltr">phonebook.json</b> שהגשר קורא במחשב שלכם, ולכן גם מי שיגיע למסד הנתונים של האתר לא יראה אותו.</p>
      <Alert info>הגבלות: הקובץ במחשב הוא קובץ רגיל בלי הצפנה, והדפדפן הזה שומר את המספרים בזיכרון המקומי שלו. אם תנקו את נתוני הדפדפן, צריך להוסיף את המספרים מחדש. הכינוי מחליף רק את הטלפון, לא את השם.</Alert>
      {contacts.error && <Alert>{contacts.error}</Alert>}

      <div className="wa-row" style={{ alignItems: "flex-end", marginTop: 10 }}>
        <Field label="שם ההורה">{(id) => <input id={id} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="טלפון (נשמר רק בדפדפן)">{(id) => <input id={id} dir="ltr" inputMode="tel" value={phone} autoComplete="off" placeholder="052-1234567" onChange={(e) => setPhone(e.target.value)} />}</Field>
        <Field label="קהל">{(id) => <select id={id} value={aud} onChange={(e) => setAud(e.target.value as Audience)}>{(Object.keys(AUDIENCE_LABEL) as Audience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}</select>}</Field>
        <button type="button" className="wa-btn" disabled={busy} onClick={add}><UserPlus size={18} aria-hidden="true" />הוספה</button>
      </div>
      {err && <p className="wa-bad" role="alert">{err}</p>}

      <p className="wa-muted" role="status" style={{ marginTop: 12 }}>
        {locals.length} אנשי קשר מקומיים באתר · {known} מספרים בדפדפן הזה
        {bridgeBook != null && <> · הגשר טען {bridgeBook} מספרים</>}
        {missing > 0 && <span className="wa-warn"> · ל-{missing} אין מספר בדפדפן הזה, ולכן לא ייכנסו לקובץ</span>}
      </p>
      {locals.length > 0 && (
        <div className="wa-table-wrap" role="region" aria-label="אנשי קשר מקומיים" tabIndex={0}>
          <table className="wa-table">
            <caption className="sh-only-sr">אנשי קשר עם מספר מקומי</caption>
            <thead><tr><th scope="col">שם</th><th scope="col">כינוי באתר</th><th scope="col">טלפון</th><th scope="col"><span className="sh-only-sr">פעולות</span></th></tr></thead>
            <tbody>
              {locals.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="wa79-ltr">{c.waId}</td>
                  <td className="wa79-ltr">{book[c.waId] ? mask(book[c.waId]) : <span className="wa-warn">לא בדפדפן הזה</span>}</td>
                  <td><button type="button" className="wa-btn danger small" disabled={busy} aria-label={`מחיקת ${c.name}`} onClick={() => remove(c.id, c.waId)}><Trash2 size={16} aria-hidden="true" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="wa-row" style={{ marginTop: 12 }}>
        <button type="button" className="wa-btn soft" disabled={Object.keys(entries).length === 0} onClick={() => download("phonebook.json", buildPhonebook(entries))}><Download size={18} aria-hidden="true" />הורדת phonebook.json</button>
      </div>
      <ol className="wa-steps" style={{ marginTop: 10 }}>
        <li>הורידו את הקובץ.</li>
        <li>העתיקו אותו לתיקייה <b dir="ltr">C:\Users\שם-המשתמש\.maoz-wa-bridge</b> (ליד הקובץ .env של הגשר), או מזגו אותו בלי למחוק רשומות קיימות עם <b dir="ltr">npm run phonebook -- phonebook.json</b> בתיקיית הגשר.</li>
        <li>הגשר קורא את הקובץ מחדש לבד. כשהמספר "הגשר טען" למעלה תואם למספר בדפדפן, הכול מוכן.</li>
      </ol>
    </section>
  );
}

export function ShortLinks({ token }: { token: string }) {
  const api = waApi(token);
  const links = useLoad(() => api.links(), [token]);
  const { act, busy } = useAct();
  const [url, setUrl] = useState("");
  const [made, setMade] = useState("");
  const [copied, setCopied] = useState("");
  const base = links.data?.base ?? null;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(""), 2500);
    } catch { /* ignore */ }
  };
  const create = async () => {
    const r = await act(() => api.addLink(url.trim()));
    if (!r) return;
    setMade(r.short);
    setUrl("");
    void links.reload();
  };

  return (
    <section className="wa-card" aria-label="קישורים קצרים">
      <h2><Link2 size={22} aria-hidden="true" style={{ verticalAlign: "-4px", marginInlineEnd: 8 }} />קישורים קצרים בלי מעקב</h2>
      <p className="wa-muted">קישור קצר נראה טוב יותר בהודעה, ואין בו שום מעקב: האתר לא סופר לחיצות, לא שומר כתובת IP ולא יודע מי לחץ. רק מנהל ראשי יכול ליצור קישור, ולכן אי אפשר לנצל אותו להפניה לאתרים זדוניים.</p>
      {links.error && <Alert>{links.error}</Alert>}
      {links.data && !base && <Alert>כתובת האתר הציבורית (PUBLIC_URL) לא מוגדרת בשרת, ולכן אי אפשר ליצור קישורים קצרים.</Alert>}
      <div className="wa-row" style={{ alignItems: "flex-end" }}>
        <Field label="כתובת מלאה (http או https)">{(id) => <input id={id} dir="ltr" value={url} maxLength={2000} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />}</Field>
        <button type="button" className="wa-btn" disabled={busy || !base || url.trim().length < 8} onClick={create}>יצירת קישור קצר</button>
      </div>
      {made && (
        <p className="wa-ok" role="status">
          נוצר: <span className="wa79-ltr">{made}</span>{" "}
          <button type="button" className="wa-btn soft small" onClick={() => copy(made)}>{copied === made ? "הועתק ✓" : "העתקה"}</button>
        </p>
      )}
      {(links.data?.links.length ?? 0) > 0 && (
        <ul className="wa79-list" aria-label="קישורים קצרים קיימים">
          {links.data!.links.map((l) => (
            <li key={l.code}>
              <span className="grow"><span className="wa79-ltr"><b>{l.code}</b> ← {l.url.length > 70 ? `${l.url.slice(0, 70)}…` : l.url}</span></span>
              {base && <button type="button" className="wa-btn soft small" onClick={() => copy(`${base.replace(/\/+$/, "")}/l/${l.code}`)}>{copied.endsWith(`/l/${l.code}`) ? "הועתק ✓" : "העתקה"}</button>}
              <button type="button" className="wa-btn danger small" disabled={busy} aria-label={`מחיקת הקישור ${l.code}`} onClick={async () => { if (await act(() => api.deleteLink(l.code), "הקישור נמחק.")) void links.reload(); }}><Trash2 size={16} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
