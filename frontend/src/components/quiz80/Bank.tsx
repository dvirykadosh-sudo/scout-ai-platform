"use client";

// שלב 80: בנק השאלות של המדריך. סינון לפי נושא וגיל, עורך שאלות (4 סוגים, תמונה וטיימר), ייבוא ויצוא CSV, וסטים.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import {
  AGE_BANDS,
  AGE_LABEL,
  CSV_TEMPLATE,
  KIND_LABEL,
  LETTERS,
  blankDraft,
  draftFromQuestion,
  draftProblem,
  draftToBody,
  type AgeBand,
  type Draft,
  type QKind,
  type QuestionOut,
} from "@/lib/quiz80";
import { useAuth, useToast } from "../Providers";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { compressPhoto } from "../cb77/Photo";
import { Field, Modal, Skeleton } from "../ui";

export interface SetOut {
  id: number;
  title: string;
  questionIds: number[];
  count: number;
}
interface TopicRow {
  topic: string;
  n: number;
}
interface ListOut {
  questions: QuestionOut[];
  topics: TopicRow[];
  total: number;
}
interface ImportOut {
  total: number;
  ok: number;
  errors: { line: number; message: string }[];
  errorCount: number;
  capped: boolean;
  preview: { kind: QKind; topic: string; prompt: string }[];
  applied: number;
}

const imgSrc = (q: { imageUrl: string; image?: string }): string => (q.image ? (q.image.startsWith("/") ? `${API_URL}${q.image}` : q.image) : q.imageUrl);

function answerText(q: QuestionOut): string {
  if (q.kind === "mcq" || q.kind === "tf") return q.options[q.answer as number] ?? "";
  if (q.kind === "order") return q.options.join(" ← ");
  const a = q.answer as { value: number; tol: number };
  return `${a.value}${a.tol ? ` (±${a.tol})` : ""}`;
}

// ───────────── עורך שאלה ─────────────

function QuestionModal({ initial, initialImage, editId, topics, onClose, onSaved }: { initial: Draft; initialImage: string; editId: number | null; topics: string[]; onClose: () => void; onSaved: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [imgNote, setImgNote] = useState("");
  const [preview, setPreview] = useState(initialImage);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setOpt = (i: number, v: string) => setD((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? v : o)) }));
  const maxOpts = d.kind === "order" ? 5 : 4;

  const changeKind = (kind: QKind) => setD((x) => ({ ...blankDraft(kind), prompt: x.prompt, topic: x.topic, ageBand: x.ageBand, secs: x.secs, explain: x.explain, imageUrl: x.imageUrl, imageId: x.imageId }));

  const pickImage = async (f: File | undefined) => {
    if (!f || !token) return;
    setImgNote("מכווצים את התמונה...");
    try {
      const blob = await compressPhoto(f);
      const r = await fetch(`${API_URL}/api/qz80/images`, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "application/octet-stream" }, body: blob });
      const j = (await r.json().catch(() => ({}))) as { id?: number; url?: string; error?: { message?: string } };
      if (!r.ok || !j.id) throw new Error(j.error?.message ?? "העלאת התמונה נכשלה");
      setD((x) => ({ ...x, imageId: j.id ?? null, imageUrl: "" }));
      setPreview(`${API_URL}${j.url}`);
      setImgNote("התמונה נשמרה");
    } catch (e) {
      setImgNote(e instanceof Error ? e.message : "העלאת התמונה נכשלה");
    }
  };

  const save = async () => {
    const p = draftProblem(d);
    if (p) {
      setErr(p);
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const body = draftToBody(d);
      if (editId) await api(`/api/qz80/questions/${editId}`, { method: "PUT", token, body });
      else await api("/api/qz80/questions", { method: "POST", token, body });
      toast(editId ? "השאלה עודכנה" : "השאלה נוספה לבנק");
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={editId ? "עריכת שאלה" : "שאלה חדשה"}
      footer={
        <>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {busy ? "שומרים..." : "שמירה"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
        </>
      }
    >
      <div className="q80-form">
        <Field label="סוג השאלה" htmlFor="qe-kind">
          <select id="qe-kind" value={d.kind} onChange={(e) => changeKind(e.target.value as QKind)}>
            {(Object.keys(KIND_LABEL) as QKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="השאלה" htmlFor="qe-prompt" hint="עד 220 תווים">
          <textarea id="qe-prompt" rows={2} maxLength={220} value={d.prompt} onChange={(e) => set("prompt", e.target.value)} />
        </Field>

        {d.kind === "tf" && (
          <fieldset className="q80-fieldset">
            <legend>המשפט הוא</legend>
            {["נכון", "לא נכון"].map((t, i) => (
              <label key={t} className="q80-check">
                <input type="radio" name="qe-tf" checked={d.right === i} onChange={() => set("right", i)} /> {t}
              </label>
            ))}
          </fieldset>
        )}

        {(d.kind === "mcq" || d.kind === "order") && (
          <fieldset className="q80-fieldset">
            <legend>{d.kind === "order" ? "הפריטים, לפי הסדר הנכון (הראשון ראשון)" : "התשובות. סמנו את הנכונה"}</legend>
            {d.options.map((o, i) => (
              <div key={i} className="q80-opt-row">
                {d.kind === "mcq" ? (
                  <input type="radio" name="qe-right" checked={d.right === i} onChange={() => set("right", i)} aria-label={`תשובה ${LETTERS[i]} היא הנכונה`} />
                ) : (
                  <span className="q80-order-n" aria-hidden="true">
                    {i + 1}
                  </span>
                )}
                <input type="text" value={o} maxLength={80} onChange={(e) => setOpt(i, e.target.value)} aria-label={d.kind === "order" ? `פריט ${i + 1}` : `תשובה ${LETTERS[i]}`} />
                {d.options.length > (d.kind === "order" ? 3 : 2) && (
                  <button
                    type="button"
                    className="btn btn-small"
                    aria-label={`הסרת ${d.kind === "order" ? "פריט" : "תשובה"} ${i + 1}`}
                    onClick={() => setD((x) => ({ ...x, options: x.options.filter((_, j) => j !== i), right: x.right >= x.options.length - 1 ? 0 : x.right }))}
                  >
                    הסרה
                  </button>
                )}
              </div>
            ))}
            {d.options.length < maxOpts && (
              <button type="button" className="btn btn-small" onClick={() => setD((x) => ({ ...x, options: [...x.options, ""] }))}>
                {d.kind === "order" ? "הוספת פריט" : "הוספת תשובה"}
              </button>
            )}
            {d.kind === "order" && <p className="hint">החניכים יראו את הפריטים מעורבבים, וידרשו לסדר אותם.</p>}
          </fieldset>
        )}

        {d.kind === "number" && (
          <div className="q80-row q80-wrap">
            <Field label="המספר הנכון" htmlFor="qe-num">
              <input id="qe-num" inputMode="decimal" dir="ltr" value={d.numValue} onChange={(e) => set("numValue", e.target.value)} />
            </Field>
            <Field label="טווח לניקוד חלקי" htmlFor="qe-range" hint="עד איזה הפרש עדיין מקבלים חלק מהנקודות. ריק = בלי">
              <input id="qe-range" inputMode="decimal" dir="ltr" value={d.numRange} onChange={(e) => set("numRange", e.target.value)} />
            </Field>
            <Field label="הפרש מותר" htmlFor="qe-tol" hint="עד כמה אפשר לטעות ועדיין נחשב נכון">
              <input id="qe-tol" inputMode="decimal" dir="ltr" value={d.numTol} onChange={(e) => set("numTol", e.target.value)} />
            </Field>
          </div>
        )}

        <div className="q80-row q80-wrap">
          <Field label="נושא" htmlFor="qe-topic">
            <input id="qe-topic" list="qe-topics" maxLength={40} value={d.topic} onChange={(e) => set("topic", e.target.value)} />
            <datalist id="qe-topics">
              {topics.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          <Field label="גיל" htmlFor="qe-age">
            <select id="qe-age" value={d.ageBand} onChange={(e) => set("ageBand", e.target.value as AgeBand)}>
              {AGE_BANDS.map((a) => (
                <option key={a} value={a}>
                  {AGE_LABEL[a]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="שניות לשאלה" htmlFor="qe-secs" hint="בין 5 ל-120">
            <input id="qe-secs" type="number" min={5} max={120} value={d.secs} onChange={(e) => set("secs", Number(e.target.value))} />
          </Field>
        </div>
        <Field label="הסבר שמוצג אחרי החשיפה (לא חובה)" htmlFor="qe-explain">
          <input id="qe-explain" maxLength={240} value={d.explain} onChange={(e) => set("explain", e.target.value)} />
        </Field>

        <div className="q80-img-edit">
          <p>
            <strong>תמונה (לא חובה)</strong>
          </p>
          <div className="q80-row q80-wrap">
            <input ref={file} type="file" accept="image/*" className="sr-only" id="qe-file" onChange={(e) => void pickImage(e.target.files?.[0])} />
            <label htmlFor="qe-file" className="btn btn-small">
              העלאת תמונה מהמכשיר
            </label>
            {(d.imageId || d.imageUrl) && (
              <button type="button" className="btn btn-small" onClick={() => (set("imageId", null), set("imageUrl", ""), setPreview(""), setImgNote("התמונה הוסרה מהשאלה"))}>
                הסרת התמונה
              </button>
            )}
          </div>
          {(preview || d.imageUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img decoding="async" loading="lazy" className="q80-thumb" src={preview || d.imageUrl} alt="תצוגה מקדימה של תמונת השאלה" />
          )}
          <p className="hint" role="status">
            {imgNote || "התמונה מכווצת אוטומטית (עד 150KB). אפשר גם להדביק קישור https למטה."}
          </p>
          <Field label="או קישור לתמונה (https)" htmlFor="qe-url">
            <input id="qe-url" dir="ltr" value={d.imageUrl} disabled={!!d.imageId} onChange={(e) => set("imageUrl", e.target.value)} placeholder="https://..." />
          </Field>
        </div>
        {err && (
          <p className="error-box" role="alert">
            {err}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ───────────── ייבוא CSV ─────────────

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [topic, setTopic] = useState("");
  const [age, setAge] = useState<AgeBand>("all");
  const [res, setRes] = useState<ImportOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (mode: "preview" | "apply") => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<ImportOut>("/api/qz80/questions/import", { method: "POST", token, body: { csv, mode, topic: topic || undefined, ageBand: age } });
      setRes(r);
      if (mode === "apply") {
        toast(`נוספו ${r.applied} שאלות לבנק`);
        onDone();
      }
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 400_000) {
      setErr("הקובץ גדול מדי. אפשר לייבא עד כ-300 שורות בכל פעם");
      return;
    }
    setCsv(await f.text());
    setRes(null);
  };
  const download = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="ייבוא שאלות מקובץ CSV"
      footer={
        <>
          <button type="button" className="btn" disabled={busy || !csv.trim()} onClick={() => void run("preview")}>
            בדיקה לפני ייבוא
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !res || !res.ok} onClick={() => void run("apply")}>
            {res?.ok ? `ייבוא ${res.ok} שאלות` : "ייבוא"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            סגירה
          </button>
        </>
      }
    >
      <p>
        עמודות: סוג, נושא, גיל, שאלה, תשובה נכונה, שגויות (עד 3), שניות, הסבר, תמונה. אפשר להכין בגיליון ולשמור כ-CSV. מבצעים בדיקה, מתקנים, ורק אז מייבאים.
      </p>
      <div className="q80-row q80-wrap">
        <button type="button" className="btn btn-small" onClick={() => download("quiz-template.csv", CSV_TEMPLATE)}>
          הורדת קובץ לדוגמה
        </button>
        <input id="imp-file" type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
        <label htmlFor="imp-file" className="btn btn-small">
          בחירת קובץ
        </label>
      </div>
      <Field label="או הדביקו כאן את התוכן" htmlFor="imp-text">
        <textarea
          id="imp-text"
          rows={6}
          dir="auto"
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setRes(null);
          }}
        />
      </Field>
      <div className="q80-row q80-wrap">
        <Field label="נושא ברירת מחדל (לשורות בלי נושא)" htmlFor="imp-topic">
          <input id="imp-topic" maxLength={40} value={topic} onChange={(e) => setTopic(e.target.value)} />
        </Field>
        <Field label="גיל ברירת מחדל" htmlFor="imp-age">
          <select id="imp-age" value={age} onChange={(e) => setAge(e.target.value as AgeBand)}>
            {AGE_BANDS.map((a) => (
              <option key={a} value={a}>
                {AGE_LABEL[a]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {res && (
        <div role="status" className="q80-import-res">
          <p>
            {res.ok} מתוך {res.total} שורות תקינות{res.capped ? ". הבנק מלא, לא כולן ייכנסו" : ""}
            {res.errorCount ? `, ${res.errorCount} עם בעיה` : ""}.
          </p>
          {res.errors.length > 0 && (
            <ul>
              {res.errors.slice(0, 12).map((e, i) => (
                <li key={i}>
                  שורה {e.line}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {res.preview.length > 0 && (
            <>
              <p>דוגמאות:</p>
              <ul>
                {res.preview.map((p, i) => (
                  <li key={i}>
                    {p.prompt} <span className="q80-note">({KIND_LABEL[p.kind]}{p.topic ? `, ${p.topic}` : ""})</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// ───────────── הבנק ─────────────

export function Bank({ onChanged, selected, setSelected }: { onChanged: () => void; selected: number[]; setSelected: (ids: number[]) => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<ListOut | null>(null);
  const [err, setErr] = useState("");
  const [topic, setTopic] = useState("");
  const [age, setAge] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ draft: Draft; id: number | null; image: string } | null>(null);
  const [imp, setImp] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [sets, setSets] = useState<SetOut[]>([]);
  const [setName, setSetName] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    const qs = new URLSearchParams();
    if (topic) qs.set("topic", topic);
    if (age) qs.set("age", age);
    if (kind) qs.set("kind", kind);
    if (q.trim()) qs.set("q", q.trim());
    try {
      const [l, s] = await Promise.all([api<ListOut>(`/api/qz80/questions?${qs}`, { token, cache: "no-store" }), api<{ sets: SetOut[] }>("/api/qz80/sets", { token, cache: "no-store" })]);
      setData(l);
      setSets(s.sets);
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token, topic, age, kind, q]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [load, q]);

  const refresh = () => {
    void load();
    onChanged();
  };
  const topicNames = useMemo(() => (data?.topics ?? []).map((t) => t.topic).filter(Boolean), [data]);
  const toggle = (id: number) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const exportCsv = async () => {
    try {
      const r = await fetch(`${API_URL}/api/qz80/questions/export.csv${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("הייצוא נכשל");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = "quiz-bank.csv";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      toast(e instanceof Error ? e.message : "הייצוא נכשל");
    }
  };
  const saveSet = async () => {
    if (!selected.length) return;
    try {
      await api("/api/qz80/sets", { method: "POST", token, body: { title: setName.trim() || `סט ${new Date().toLocaleDateString("he-IL")}`, questionIds: selected } });
      setSetName("");
      toast("הסט נשמר. אפשר לבחור אותו כשפותחים משחק");
      refresh();
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  if (err && !data)
    return (
      <p className="error-box" role="alert">
        {err}
      </p>
    );
  if (!data) return <Skeleton lines={5} label="טוען את הבנק..." />;

  return (
    <div className="q80-bank">
      <div className="q80-row q80-wrap no-print">
        <button type="button" className="btn btn-primary" onClick={() => setEdit({ draft: blankDraft(), id: null, image: "" })}>
          שאלה חדשה
        </button>
        <button type="button" className="btn" onClick={() => setImp(true)}>
          ייבוא מ-CSV
        </button>
        <button type="button" className="btn" onClick={() => void exportCsv()} disabled={!data.total}>
          ייצוא ל-CSV
        </button>
      </div>

      <div className="q80-filters card no-print" role="search" aria-label="סינון שאלות">
        <Field label="חיפוש" htmlFor="bk-q">
          <input id="bk-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Field label="נושא" htmlFor="bk-topic">
          <select id="bk-topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">הכול</option>
            {data.topics.filter((t) => t.topic).map((t) => (
              <option key={t.topic} value={t.topic}>
                {t.topic} ({t.n})
              </option>
            ))}
          </select>
        </Field>
        <Field label="גיל" htmlFor="bk-age">
          <select id="bk-age" value={age} onChange={(e) => setAge(e.target.value)}>
            <option value="">הכול</option>
            {AGE_BANDS.map((a) => (
              <option key={a} value={a}>
                {AGE_LABEL[a]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="סוג" htmlFor="bk-kind">
          <select id="bk-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">הכול</option>
            {(Object.keys(KIND_LABEL) as QKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <p className="q80-note" role="status">
        {data.questions.length} שאלות מוצגות מתוך {data.total} בבנק. נבחרו {selected.length}.
      </p>

      {selected.length > 0 && (
        <div className="card q80-row q80-wrap no-print">
          <label htmlFor="bk-setname" className="sr-only">
            שם לסט
          </label>
          <input id="bk-setname" placeholder="שם לסט (לא חובה)" maxLength={60} value={setName} onChange={(e) => setSetName(e.target.value)} />
          <button type="button" className="btn" onClick={() => void saveSet()}>
            שמירת הנבחרות כסט
          </button>
          <button type="button" className="btn btn-small" onClick={() => setSelected([])}>
            ניקוי בחירה
          </button>
        </div>
      )}

      {data.questions.length === 0 ? (
        <p className="card">{data.total ? "אין שאלות שמתאימות לסינון." : "הבנק ריק. הוסיפו שאלה, או ייבאו מקובץ CSV."}</p>
      ) : (
        <ul className="q80-qlist">
          {data.questions.map((x) => (
            <li key={x.id} className="card">
              <div className="q80-qrow">
                <input id={`qsel-${x.id}`} type="checkbox" checked={selected.includes(x.id)} onChange={() => toggle(x.id)} aria-label={`בחירת השאלה: ${x.prompt}`} />
                <div className="q80-qbody">
                  <p className="q80-qprompt">{x.prompt}</p>
                  <p className="q80-note">
                    {KIND_LABEL[x.kind]} · {x.topic || "בלי נושא"} · {AGE_LABEL[x.ageBand]} · {x.secs} שנ׳ · תשובה: {answerText(x)}
                  </p>
                </div>
                {imgSrc(x) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img decoding="async" className="q80-thumb q80-thumb-small" src={imgSrc(x)} alt="" loading="lazy" />
                )}
                <div className="q80-row no-print">
                  <button type="button" className="btn btn-small" onClick={() => setEdit({ draft: draftFromQuestion(x), id: x.id, image: x.imageId ? imgSrc(x) : "" })}>
                    עריכה
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    aria-label={`מחיקת השאלה: ${x.prompt}`}
                    onClick={() =>
                      setConfirm({
                        title: "למחוק את השאלה?",
                        message: "היא תוסר גם מהסטים שהיא נמצאת בהם. משחקים שכבר נפתחו לא ישתנו.",
                        confirmLabel: "מחיקה",
                        danger: true,
                        run: async () => {
                          try {
                            await api(`/api/qz80/questions/${x.id}`, { method: "DELETE", token });
                            setSelected(selected.filter((s) => s !== x.id));
                            refresh();
                          } catch (e) {
                            toast(errorMessage(e));
                          }
                        },
                      })
                    }
                  >
                    מחיקה
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {sets.length > 0 && (
        <section className="card" aria-label="הסטים שלי">
          <h3>הסטים שלי</h3>
          <ul className="q80-sets">
            {sets.map((s) => (
              <li key={s.id} className="q80-row q80-wrap">
                <span>
                  {s.title} <span className="q80-note">({s.count} שאלות)</span>
                </span>
                <button type="button" className="btn btn-small" onClick={() => setSelected(s.questionIds)}>
                  בחירת הסט
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  aria-label={`מחיקת הסט ${s.title}`}
                  onClick={() =>
                    setConfirm({
                      title: "למחוק את הסט?",
                      message: "השאלות עצמן נשארות בבנק.",
                      confirmLabel: "מחיקה",
                      danger: true,
                      run: async () => {
                        try {
                          await api(`/api/qz80/sets/${s.id}`, { method: "DELETE", token });
                          refresh();
                        } catch (e) {
                          toast(errorMessage(e));
                        }
                      },
                    })
                  }
                >
                  מחיקה
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {edit && (
        <QuestionModal
          initial={edit.draft}
          initialImage={edit.image}
          editId={edit.id}
          topics={topicNames}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            refresh();
          }}
        />
      )}
      {imp && (
        <ImportModal
          onClose={() => setImp(false)}
          onDone={() => {
            refresh();
          }}
        />
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
