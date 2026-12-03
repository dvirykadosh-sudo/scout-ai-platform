"use client";

import { celebrate } from "@/lib/celebrate";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, downloadDocx, errorMessage, storageGet, storageSet, ApiError } from "@/lib/api";
import { AGE_GROUPS, DEFAULT_STYLE, METHODS, ROLES, STYLE_OPTIONS, type StyleKey, type StyleSettings } from "@/lib/constants";
import type { Activity } from "@/lib/types";
import { ActivityBody, ActivityMeta, ActivityStats } from "./ActivityView";
import { useAuth, useToast } from "./Providers";
import { LivePreview } from "./LivePreview";
import { useKinds } from "@/lib/kinds";
import { StylePicker } from "./StylePicker";
import { Field } from "./ui";
import { ActivitySkeleton } from "./lux/ActivitySkeleton";
import { GlassProgress, useEstimatedProgress } from "./v21/GlassProgress";
import { GenerationPhases } from "./GenerationPhases";

const STEPS = ["פרטי הפעולה", "מצבים פדגוגיים", "שיטות וזמנים", "סגנון כתיבה", "סקירה ויצירה"];
const LAST = STEPS.length - 1;
const STYLE_KEY = "scout.style.current";

interface Form {
  topic: string;
  value: string;
  tribe: string;
  battalion: string;
  instructor: string;
  role: string;
  participants: string;
  ageGroup: string;
  activeScouting: boolean;
  energeticMode: boolean;
  kind: string;
}

const EMPTY: Form = {
  topic: "",
  value: "",
  tribe: "שבט מעוז",
  battalion: "",
  instructor: "",
  role: ROLES[0],
  participants: "20",
  ageGroup: "כיתה ח' - מעורב",
  activeScouting: false,
  energeticMode: false,
  kind: "",
};

type Errors = Record<string, string>;
const REMEMBER_KEY = "scout.form";
const DRAFT_KEY = "scout.draft";
interface Draft {
  form: Form;
  sel: Record<string, string>;
  step: number;
}

export function Generator() {
  const toast = useToast();
  const { token, user } = useAuth();
  const params = useSearchParams();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Form>(EMPTY);
  const [sel, setSel] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const estProgress = useEstimatedProgress(busy, 60000); // שלב 67: הערכה בלבד, השרת לא מדווח התקדמות
  const [result, setResult] = useState<Activity | null>(null);
  const [exporting, setExporting] = useState(false);
  const [style, setStyle] = useState<StyleSettings>(DEFAULT_STYLE);
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [promptText, setPromptText] = useState("");
  const [pasted, setPasted] = useState("");
  const [extBusy, setExtBusy] = useState(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const kinds = useKinds();
  const kindApplied = useRef(false);
  const [topicBusy, setTopicBusy] = useState(false);
  // שלב 125: נושא שנכתב בשער הבית מועבר לטופס
  useEffect(() => {
    const onTopic = (e: Event) => {
      const t = String((e as CustomEvent<{ topic?: string }>).detail?.topic ?? "").slice(0, 120);
      if (t) setForm((f) => ({ ...f, topic: t }));
    };
    window.addEventListener("maoz-topic", onTopic);
    return () => window.removeEventListener("maoz-topic", onTopic);
  }, []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftChecked = useRef(false);

  // autosave: a draft survives closing the tab or a dropped connection
  useEffect(() => {
    if (!draftChecked.current) {
      draftChecked.current = true;
      try {
        const raw = storageGet(DRAFT_KEY);
        if (raw) {
          const d = JSON.parse(raw) as Draft;
          if (d?.form?.topic || Object.keys(d?.sel ?? {}).length) setDraft(d);
        }
      } catch {
        /* ignore */
      }
      return;
    }
    if (result || draft) return;
    const t = window.setTimeout(() => {
      if (form.topic.trim() || Object.keys(sel).length) storageSet(DRAFT_KEY, JSON.stringify({ form, sel, step }));
    }, 600);
    return () => window.clearTimeout(t);
  }, [form, sel, step, result, draft]);
  const clearDraft = () => storageSet(DRAFT_KEY, "");
  const restoreDraft = () => {
    if (!draft) return;
    setForm({ ...EMPTY, ...draft.form });
    setSel(draft.sel ?? {});
    setStep(Math.min(Math.max(draft.step ?? 0, 0), LAST));
    setDraft(null);
    toast("הטיוטה שוחזרה", { kind: "success" });
  };
  const dropDraft = () => {
    clearDraft();
    setDraft(null);
  };

  // remembered fields + method preselected from the methods library
  useEffect(() => {
    const raw = storageGet(REMEMBER_KEY);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as Partial<Form>;
        setForm((f) => ({ ...f, tribe: saved.tribe ?? f.tribe, battalion: saved.battalion ?? f.battalion, instructor: saved.instructor ?? f.instructor, role: saved.role ?? f.role }));
      } catch {
        /* ignore */
      }
    }
    const t = params.get("topic");
    const v = params.get("value");
    if (t) setForm((f) => ({ ...f, topic: t.slice(0, 120), value: (v ?? f.value).slice(0, 120) }));
    const m = params.get("method");
    if (m && METHODS.some((x) => x.name === m)) setSel({ [m]: "10" });
    const k = params.get("kind");
    if (k) setForm((f) => ({ ...f, kind: k }));
    // שלב 62ב: מעוז מעביר גם שכבת גיל ("כיתה ו' - מעורב")
    const a = params.get("age");
    if (a && /^כיתה [א-י]{1,2}' - (בנים|בנות|מעורב)$/.test(a)) setForm((f) => ({ ...f, ageGroup: a }));
  }, [params]);

  // a kind chosen through the link fills the methods and modes once the kinds arrive
  useEffect(() => {
    if (kindApplied.current || !form.kind || !kinds.length) return;
    kindApplied.current = true;
    const k = kinds.find((x) => x.id === form.kind);
    if (k && Object.keys(sel).length === 0) {
      setSel(Object.fromEntries(k.methods.map((m) => [m.name, String(m.minutes)])));
      setForm((f) => ({ ...f, activeScouting: k.scouting, energeticMode: k.energetic }));
    }
  }, [form.kind, kinds, sel]);

  const pickKind = (id: string) => {
    kindApplied.current = true;
    const k = kinds.find((x) => x.id === id);
    if (!k) {
      setForm((f) => ({ ...f, kind: "" }));
      return;
    }
    setSel(Object.fromEntries(k.methods.map((m) => [m.name, String(m.minutes)])));
    setForm((f) => ({ ...f, kind: id, activeScouting: k.scouting, energeticMode: k.energetic }));
    toast(`נבחרו שיטות וזמנים של ${k.label} (${k.minutes} דקות). אפשר לשנות בשלב "שיטות וזמנים"`, { kind: "info" });
  };

  const randomTopic = async () => {
    setTopicBusy(true);
    try {
      const r = await api<{ topic: string; value: string }>(`/api/topics/random${form.kind ? `?kind=${form.kind}` : ""}`, { token });
      setForm((f) => ({ ...f, topic: r.topic, value: r.value }));
      setErrors((e) => {
        const n = { ...e };
        delete n.topic;
        return n;
      });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setTopicBusy(false);
  };

  // last used writing style + whether the server has an AI key
  useEffect(() => {
    const raw = storageGet(STYLE_KEY);
    if (raw) {
      try {
        setStyle({ ...DEFAULT_STYLE, ...(JSON.parse(raw) as Partial<StyleSettings>) });
      } catch {
        /* ignore */
      }
    }
    api<{ aiEnabled: boolean }>("/api/meta")
      .then((m) => setAiEnabled(m.aiEnabled))
      .catch(() => setAiEnabled(false));
  }, []);

  // signed-in instructors: style saved in the account + name prefilled
  useEffect(() => {
    if (!token || !user) return;
    setForm((f) => (f.instructor ? f : { ...f, instructor: user.displayName }));
    api<{ style: Partial<StyleSettings> | null }>("/api/me/style", { token })
      .then((r) => r.style && setStyle({ ...DEFAULT_STYLE, ...r.style }))
      .catch(() => {});
  }, [token, user]);

  const saveStyleToAccount = async () => {
    if (!token) return;
    try {
      await api("/api/me/style", { method: "PUT", token, body: { style } });
      toast("הסגנון נשמר בחשבון שלכם", { kind: "success" });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };

  // move keyboard/screen-reader focus to the new step heading
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    stepHeading.current?.focus();
  }, [step]);

  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => {
      if (!e[k]) return e;
      const n = { ...e };
      delete n[k];
      return n;
    });
  };

  const total = Object.values(sel).reduce((s, v) => s + (Number(v) || 0), 0);
  const methodCount = Object.keys(sel).length;

  const validate = (s: number): Errors => {
    const e: Errors = {};
    if (s === 0) {
      if (form.topic.trim().length < 2) e.topic = "יש להזין נושא לפעולה";
      if (!form.instructor.trim()) e.instructor = "יש להזין שם מדריך/ה";
      const n = Number(form.participants);
      if (!Number.isInteger(n) || n < 1 || n > 200) e.participants = "מספר משתתפים בין 1 ל-200";
      if (!form.tribe.trim()) e.tribe = "יש להזין שם שבט";
    }
    if (s === 2) {
      if (methodCount === 0) e.methods = "יש לבחור לפחות שיטה אחת";
      else {
        for (const [name, v] of Object.entries(sel)) {
          const n = Number(v);
          if (!Number.isInteger(n) || n < 1 || n > 120) e[`m:${name}`] = "בין 1 ל-120 דקות";
        }
        if (!Object.keys(e).length && (total < 5 || total > 180)) e.methods = `זמן הפעולה הכולל הוא ${total} דקות, וחייב להיות בין 5 ל-180`;
      }
    }
    return e;
  };

  // after a failed validation, move focus to the first invalid field so keyboard and screen-reader users land on it
  const focusFirst = (e: Errors) => {
    const key = Object.keys(e)[0];
    const id = key?.startsWith("m:") ? `method-min-${METHODS.findIndex((m) => m.name === key.slice(2))}` : key;
    window.setTimeout(() => document.getElementById(id ?? "")?.focus(), 60);
  };

  const go = (target: number) => {
    // going forward validates every step on the way
    if (target > step) {
      for (let s = step; s < target; s++) {
        const e = validate(s);
        if (Object.keys(e).length) {
          setErrors(e);
          setStep(s);
          focusFirst(e);
          return;
        }
      }
    }
    setErrors({});
    setStep(target);
  };

  const toggleMethod = (name: string, on: boolean) => {
    setSel((s) => {
      const n = { ...s };
      if (on) n[name] = n[name] ?? "10";
      else delete n[name];
      return n;
    });
    setErrors((e) => {
      const n = { ...e };
      delete n.methods;
      delete n[`m:${name}`];
      return n;
    });
  };

  const buildBody = () => ({
    topic: form.topic.trim(),
    value: form.value.trim(),
    ageGroup: form.ageGroup,
    participants: Number(form.participants),
    tribe: form.tribe.trim(),
    battalion: form.battalion.trim(),
    instructor: form.instructor.trim(),
    role: form.role,
    activeScouting: form.activeScouting,
    energeticMode: form.energeticMode,
    ...(form.kind ? { kind: form.kind } : {}),
    methods: Object.entries(sel).map(([name, minutes]) => ({ name, minutes: Number(minutes) })),
    style,
  });

  const makePrompt = async () => {
    for (const s of [0, 2]) {
      const e = validate(s);
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(s);
        focusFirst(e);
        return;
      }
    }
    setExtBusy(true);
    try {
      const r = await api<{ prompt: string }>("/api/activities/prompt", { method: "POST", token, body: buildBody() });
      setPromptText(r.prompt);
      storageSet(STYLE_KEY, JSON.stringify(style));
      try {
        await navigator.clipboard.writeText(r.prompt);
        toast("ההנחיה הועתקה. הדביקו אותה ב-Claude או ב-ChatGPT", { kind: "success" });
      } catch {
        toast("לא הצלחתי להעתיק אוטומטית. סמנו את ההנחיה למטה והעתיקו ידנית", { kind: "info" });
      }
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setExtBusy(false);
  };

  const importReply = async () => {
    setExtBusy(true);
    try {
      const a = await api<Activity>("/api/activities/import", { method: "POST", token, body: { input: buildBody(), text: pasted } });
      clearDraft();
      setResult(a);
      celebrate();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setExtBusy(false);
  };

  const create = async () => {
    for (const s of [0, 2]) {
      const e = validate(s);
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(s);
        focusFirst(e);
        return;
      }
    }
    setBusy(true);
    setErrors({});
    try {
      const a = await api<Activity>("/api/activities/generate", { method: "POST", token, body: buildBody() });
      storageSet(STYLE_KEY, JSON.stringify(style));
      if (token) api("/api/me/style", { method: "PUT", token, body: { style } }).catch(() => {});
      storageSet(REMEMBER_KEY, JSON.stringify({ tribe: form.tribe, battalion: form.battalion, instructor: form.instructor, role: form.role }));
      clearDraft();
      setResult(a);
      celebrate();
    } catch (e) {
      if (e instanceof ApiError && e.fields) {
        const next: Errors = {};
        let target = LAST;
        for (const [k, msgs] of Object.entries(e.fields)) {
          const root = k.split(".")[0];
          next[root] = msgs[0];
          target = Math.min(target, root === "methods" ? 2 : root === "style" ? 3 : 0);
        }
        setErrors(next);
        setStep(target);
      }
      toast(errorMessage(e), { kind: "error" });
    }
    setBusy(false);
  };

  const exportWord = async () => {
    if (!result) return;
    setExporting(true);
    try {
      await downloadDocx(result.id, result.title);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setExporting(false);
  };

  const emergency = () => {
    setSel({ "משחק תחרות": "3", "דיון בשאלה": "5", "שיתוף": "2" });
    setErrors({});
    toast("נבחרו שלוש שיטות בסך 10 דקות. אפשר לשנות אותן בשלב 'שיטות וזמנים'", { kind: "info" });
  };

  const instantEmergency = async () => {
    const e: Errors = {};
    if (!form.instructor.trim()) e.instructor = "יש להזין שם מדריך/ה";
    if (Object.keys(e).length) {
      setErrors(e);
      setStep(0);
      focusFirst(e);
      return;
    }
    setBusy(true);
    try {
      const body = {
        ...(form.topic.trim() ? { topic: form.topic.trim() } : {}),
        value: form.value.trim(),
        ageGroup: form.ageGroup,
        tribe: form.tribe,
        instructor: form.instructor.trim(),
        role: form.role,
        participants: Number(form.participants) || 20,
        style,
        seed: Math.floor(Math.random() * 1000),
      };
      const a = await api<Activity>("/api/activities/emergency", { method: "POST", token, body });
      clearDraft();
      setResult(a);
      celebrate();
    } catch (err) {
      toast(errorMessage(err), { kind: "error" });
    }
    setBusy(false);
  };

  const reset = () => {
    clearDraft();
    setResult(null);
    setSel({});
    setErrors({});
    setStep(0);
    setForm((f) => ({ ...EMPTY, tribe: f.tribe, battalion: f.battalion, instructor: f.instructor, role: f.role }));
  };

  /* ───────── result ───────── */
  if (busy) {
    return (
      <div aria-live="polite">
        <h2 className="section-title">יוצר את הפעולה...</h2>
        <GenerationPhases progress={estProgress} />
        <GlassProgress value={estProgress} label="התקדמות יצירת הפעולה (הערכה)" estimated />
        <ActivitySkeleton stages={5} label="הפעולה נוצרת, זה לוקח כדקה" />
      </div>
    );
  }

  if (result) {
    return (
      <article className="card glass result" aria-labelledby="result-title">
        <h2 id="result-title" ref={resultHeading} tabIndex={-1}>
          {result.title}
        </h2>
        <p className="hint">{result.source === "ai" ? "הפעולה נוצרה בעזרת AI ונשמרה במאגר." : result.source === "external" ? "הפעולה יובאה מה-AI החיצוני ונשמרה במאגר." : "הפעולה נוצרה ממחולל התבניות המובנה ונשמרה במאגר."}</p>
        <ActivityMeta a={result} />
        <ActivityStats a={result} />
        <ActivityBody a={result} />
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={exportWord} disabled={exporting}>
            {exporting ? "מכין קובץ..." : "ייצוא ל-Word"}
          </button>
          <Link className="btn" href={`/field/${result.id}`}>
            מצב הדרכה בשטח
          </Link>
          <Link className="btn" href={`/library/${result.id}`}>
            פתיחה במאגר
          </Link>
          <button type="button" className="btn" onClick={reset}>
            יצירת פעולה נוספת
          </button>
        </div>
      </article>
    );
  }

  /* ───────── wizard ───────── */
  const err = (k: string) => errors[k];
  const ageOptions = AGE_GROUPS;

  return (
    <div className="wizard-layout">
    <form
      className="wizard"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step < LAST) go(step + 1);
        else create();
      }}
    >
      <GlassProgress value={Math.round((step / LAST) * 100)} label={`התקדמות בשלבי הטופס: שלב ${step + 1} מתוך ${STEPS.length}`} />
      <ol className="stepper" aria-label="שלבי יצירת הפעולה">
        {STEPS.map((label, i) => (
          <li key={label} className={`${i < step ? "done" : ""} ${i === step ? "current" : ""}`}>
            <button type="button" aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              <span className="step-num" aria-hidden="true">
                {i + 1}
              </span>
              {label}
              {i < step && <span className="sr-only"> (הושלם)</span>}
            </button>
          </li>
        ))}
      </ol>

      {draft && (
        <div className="card draft-banner" role="region" aria-label="טיוטה שמורה">
          <p>
            <strong>נמצאה טיוטה שלא הושלמה{draft.form.topic ? `: ${draft.form.topic}` : ""}.</strong> רוצים להמשיך מאיפה שעצרתם?
          </p>
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={restoreDraft}>
              שחזור הטיוטה
            </button>
            <button type="button" className="btn" onClick={dropDraft}>
              מחיקת הטיוטה
            </button>
          </div>
        </div>
      )}

      {step === 0 && (
        <div className="card emergency">
          <p>
            <strong>אין זמן להתכונן?</strong> בלחיצה אחת נבחרות שיטות בסך 10 דקות, ונשאר רק להזין נושא ושם.
          </p>
          <button type="button" className="btn" onClick={emergency}>
            פעולת חירום של 10 דקות
          </button>{" "}
          <button type="button" className="btn btn-primary" onClick={instantEmergency}>
            יצירה מיידית: 10 דקות בלי ציוד
          </button>
          <p className="hint">הכפתור השני בונה פעולה שלמה מוכנה להפעלה עכשיו, עם משחק בעל פה ושלוש שאלות. צריך רק שם מדריך/ה, ונושא אם יש.</p>
        </div>
      )}

      <section className="card glass" aria-labelledby="step-title">
        <h2 id="step-title" className="section-title" ref={stepHeading} tabIndex={-1}>
          {STEPS[step]}
        </h2>

        {step === 0 && (
          <div className="form-grid">
            <Field label="נושא הפעולה" htmlFor="topic" error={err("topic")}>
              <input id="topic" value={form.topic} onChange={(e) => set("topic", e.target.value)} aria-invalid={!!err("topic")} aria-describedby={err("topic") ? "topic-err" : undefined} autoComplete="off" />
            </Field>
            <div className="span-2">
              <button type="button" className="btn" onClick={randomTopic} disabled={topicBusy}>
                {topicBusy ? "מחפש..." : "אין נושא? הציעו לי נושא וערך"}
              </button>
            </div>
            <Field label="ערך מוביל" htmlFor="value" hint="לא חובה. אם ריק, הנושא ישמש כערך." error={err("value")}>
              <input id="value" value={form.value} onChange={(e) => set("value", e.target.value)} autoComplete="off" />
            </Field>
            <Field label="סוג הפעולה" htmlFor="kind" hint={kinds.find((k) => k.id === form.kind)?.short ?? "לא חובה. בחירה ממלאת שיטות וזמנים מתאימים."}>
              <select id="kind" value={form.kind} onChange={(e) => pickKind(e.target.value)}>
                <option value="">ללא סוג מיוחד</option>
                {kinds.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="שם השבט" htmlFor="tribe" error={err("tribe")}>
              <input id="tribe" value={form.tribe} onChange={(e) => set("tribe", e.target.value)} />
            </Field>
            <Field label="גדוד" htmlFor="battalion" error={err("battalion")}>
              <input id="battalion" value={form.battalion} onChange={(e) => set("battalion", e.target.value)} />
            </Field>
            <Field label="שם המדריך/ה" htmlFor="instructor" error={err("instructor")}>
              <input id="instructor" value={form.instructor} onChange={(e) => set("instructor", e.target.value)} aria-invalid={!!err("instructor")} aria-describedby={err("instructor") ? "instructor-err" : undefined} autoComplete="name" />
            </Field>
            <Field label="תפקיד" htmlFor="role">
              <select id="role" value={form.role} onChange={(e) => set("role", e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
            <Field label="מספר משתתפים" htmlFor="participants" error={err("participants")}>
              <input id="participants" type="number" min={1} max={200} value={form.participants} onChange={(e) => set("participants", e.target.value)} aria-invalid={!!err("participants")} aria-describedby={err("participants") ? "participants-err" : undefined} />
            </Field>
            <Field label="שכבת גיל" htmlFor="ageGroup" error={err("ageGroup")}>
              <select id="ageGroup" value={form.ageGroup} onChange={(e) => set("ageGroup", e.target.value)}>
                {ageOptions.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="toggle-grid">
            <label className={`toggle-card ${form.activeScouting ? "on" : ""}`}>
              <input type="checkbox" checked={form.activeScouting} onChange={(e) => set("activeScouting", e.target.checked)} />
              <span>
                <strong>זמן צופיות מעשי</strong>
                <small>שלב מעשי אמיתי בפעולה: קשרים, פיוניריה או עזרה ראשונה.</small>
              </span>
            </label>
            <label className={`toggle-card ${form.energeticMode ? "on" : ""}`}>
              <input type="checkbox" checked={form.energeticMode} onChange={(e) => set("energeticMode", e.target.checked)} />
              <span>
                <strong>מצב תנועתי</strong>
                <small>משחקי ישיבה הופכים למשימות ריצה ותנועה.</small>
              </span>
            </label>
          </div>
        )}

        {step === 2 && (
          <>
            <p className="hint">בחרו שיטה אחת או יותר, וכתבו כמה זמן כל שיטה תיקח. זמן הפעולה הכולל הוא הסכום.</p>
            <div className="method-grid" role="group" aria-label="12 שיטות הדרכה">
              {METHODS.map((m, idx) => {
                const on = m.name in sel;
                const eid = `method-min-${idx}`;
                return (
                  <div key={m.name} className={`method-card ${on ? "on" : ""}`}>
                    <label className="method-check">
                      <input type="checkbox" checked={on} onChange={(e) => toggleMethod(m.name, e.target.checked)} />
                      <span>
                        <strong>{m.name}</strong>
                        <small>{m.description}</small>
                      </span>
                    </label>
                    {on && (
                      <div className={`method-time ${err(`m:${m.name}`) ? "has-error" : ""}`}>
                        <label htmlFor={eid}>כמה זמן היא תיקח? (בדקות)</label>
                        <input
                          id={eid}
                          type="number"
                          min={1}
                          max={120}
                          value={sel[m.name]}
                          onChange={(e) => setSel((s) => ({ ...s, [m.name]: e.target.value }))}
                          aria-invalid={!!err(`m:${m.name}`)}
                          aria-describedby={err(`m:${m.name}`) ? `${eid}-err` : undefined}
                        />
                        {err(`m:${m.name}`) && (
                          <p className="error-text" id={`${eid}-err`} role="alert">
                            {err(`m:${m.name}`)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="total" aria-live="polite">
              זמן הפעולה הכולל: <strong>{total}</strong> דקות ({methodCount} שיטות)
            </p>
            {err("methods") && (
              <p className="error-text" role="alert">
                {err("methods")}
              </p>
            )}
          </>
        )}

        {step === 3 && <StylePicker value={style} onChange={setStyle} aiEnabled={aiEnabled} onSaveAccount={token ? saveStyleToAccount : undefined} />}

        {step === LAST && (
          <div>
            <dl className="review">
              <div>
                <dt>נושא</dt>
                <dd>{form.topic}</dd>
              </div>
              <div>
                <dt>ערך מוביל</dt>
                <dd>{form.value || form.topic}</dd>
              </div>
              <div>
                <dt>מדריך/ה</dt>
                <dd>
                  {form.instructor} ({form.role})
                </dd>
              </div>
              <div>
                <dt>שבט</dt>
                <dd>
                  {form.tribe}
                  {form.battalion ? `, גדוד ${form.battalion}` : ""}
                </dd>
              </div>
              <div>
                <dt>שכבת גיל</dt>
                <dd>
                  {form.ageGroup}, {form.participants} משתתפים
                </dd>
              </div>
              <div>
                <dt>מצבים</dt>
                <dd>{[form.activeScouting && "זמן צופיות מעשי", form.energeticMode && "מצב תנועתי"].filter(Boolean).join(", ") || "ללא"}</dd>
              </div>
              <div>
                <dt>שיטות</dt>
                <dd>{Object.entries(sel).map(([n, m]) => `${n} (${m} דק')`).join(", ")}</dd>
              </div>
              <div>
                <dt>זמן כולל</dt>
                <dd>{total} דקות</dd>
              </div>
              <div>
                <dt>סגנון כתיבה</dt>
                <dd>
                  {(["tone", "address", "length"] as StyleKey[]).map((k) => (STYLE_OPTIONS[k].options as Record<string, string>)[style[k]]).join(", ")}
                  {style.sample ? ", עם דוגמה שלכם" : ""}
                </dd>
              </div>
            </dl>

            <details className="card external">
              <summary>אפשרות נוספת: לכתוב עם Claude או ChatGPT בצ'אט</summary>
              <p className="hint">
                {aiEnabled
                  ? "אפשר גם לעבוד בצ'אט חיצוני ולהחזיר לכאן את התוצאה."
                  : "כשאין מפתח AI בשרת, זו הדרך שבה הטקסט באמת נשמע כמוכם: מעתיקים הנחיה מוכנה (עם הדוגמה והסגנון שבחרתם), מדביקים בצ'אט, ומדביקים כאן את התשובה. היא תישמר במאגר ותקבל Word ומצב שטח."}
              </p>
              <div className="actions">
                <button type="button" className="btn" onClick={makePrompt} disabled={extBusy}>
                  {extBusy ? "מכין..." : "1. העתק הנחיה"}
                </button>
              </div>
              {promptText && (
                <div className="field">
                  <label htmlFor="ext-prompt">ההנחיה (אם ההעתקה האוטומטית לא עבדה)</label>
                  <textarea id="ext-prompt" rows={5} readOnly value={promptText} onFocus={(e) => e.currentTarget.select()} />
                </div>
              )}
              <div className="field">
                <label htmlFor="ext-reply">2. הדביקו כאן את התשובה של ה-AI</label>
                <textarea id="ext-reply" rows={7} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="### פתיחה (5 דקות) ..." />
              </div>
              <button type="button" className="btn btn-primary" onClick={importReply} disabled={extBusy || pasted.trim().length < 40}>
                שמירת הפעולה במאגר
              </button>
            </details>
          </div>
        )}

        <div className="wizard-nav">
          {step > 0 && (
            <button type="button" className="btn" onClick={() => go(step - 1)}>
              חזרה
            </button>
          )}
          <button type="submit" className="btn btn-primary">
            {step < LAST ? "המשך" : "צור פעולה חכמה"}
          </button>
        </div>
      </section>
    </form>
    <LivePreview form={form} sel={sel} style={style} />
    </div>
  );
}
