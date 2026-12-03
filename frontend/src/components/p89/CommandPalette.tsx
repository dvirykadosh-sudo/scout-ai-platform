"use client";

// שלב 89: פלטת הפקודות בקובץ משלה. נטענת אחרי שהעמוד מוכן (או בלחיצה הראשונה על Ctrl+K), דרך LazyPalette.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useA11y, useAuth } from "../Providers";

/** 231: חיפוש מהיר בכל האתר עם Ctrl+K (או Cmd+K). */
const PAGES: [string, string][] = [
  ["דף הבית", "/"], ["כתיבת פעולה משלי", "/write"], ["מאגר הפעולות", "/library"], ["עוזר הכתיבה", "/assistant"], ["פעולת חירום", "/quick"],
  ["תכנון תקופתי", "/plan"], ["ספריית המתודות", "/methods"], ["כלים ורעיונות", "/tools"], ["סיפורים", "/stories"], ["משחקי היכרות", "/icebreakers"],
  ["אתגרים", "/challenges"], ["חידונים ומשחק חי", "/quiz"], ["משחקים לפעולה", "/games"], ["מה יש בארון", "/cupboard"], ["יומן ותזכורות", "/calendar"], ["לוח צוות", "/team"], ["מה חדש", "/whats-new"],
  ["התקנה בטלפון", "/install"], ["עזרה", "/help"], ["החשבון שלי", "/account"], ["נגישות", "/accessibility"], ["לוח ניהול", "/admin"],
];
type PalItem = { id: string; t: string; kind: string; h?: string; run?: () => void; hint?: string };
const RECENT_KEY = "scout.recent";
/** שלב 87: עמודים אחרונים, לפלטת הפקודות */
function pushRecent(path: string, title: string) {
  try {
    const cur = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as [string, string][];
    const next = [[path, title] as [string, string], ...cur.filter(([p]) => p !== path)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}
function readRecent(): [string, string][] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === "string" && x[0].startsWith("/")).slice(0, 6) : [];
  } catch {
    return [];
  }
}
/** שלב 87: פלטת פקודות. Ctrl+K (או Cmd+K) בכל עמוד: עמודים, פעולות מהמאגר (חיפוש חכם), המסמכים שלי, עמודים אחרונים ופקודות מהירות.
 *  חלון dialog אמיתי (מיקוד כלוא, Esc, החזרת מיקוד), ותיבת חיפוש מסוג combobox עם רשימת אפשרויות לקורא מסך. */
export function CommandPalette({ startOpen = false }: { startOpen?: boolean }) {
  const { token, user } = useAuth();
  const { cycleTheme, toggleContrast } = useA11y();
  const router = useRouter();
  const dlg = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(startOpen);
  const [q, setQ] = useState("");
  const [docs, setDocs] = useState<{ id: number; title: string }[]>([]);
  const [acts, setActs] = useState<{ id: number; title: string; ageGroup?: string; minutes?: number }[]>([]);
  const [recent, setRecent] = useState<[string, string][]>([]);
  const [sel, setSel] = useState(0);
  // שומרים את העמוד הנוכחי ברשימת האחרונים (אחרי שהכותרת התעדכנה)
  useEffect(() => {
    const t = window.setTimeout(() => pushRecent(location.pathname + location.search, (document.title || "").split(" | ")[0].slice(0, 60)), 900);
    return () => window.clearTimeout(t);
  });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    const ev = () => setOpen(true);
    window.addEventListener("keydown", k);
    window.addEventListener("scout:palette", ev);
    // מעכשיו הפלטה מטפלת במקשים בעצמה. אם ביקשו לפתוח בזמן הטעינה, פותחים עכשיו
    const w = window as unknown as { __palReady?: boolean; __palWantOpen?: boolean };
    w.__palReady = true;
    if (w.__palWantOpen) {
      w.__palWantOpen = false;
      setOpen(true);
    }
    return () => {
      w.__palReady = false;
      window.removeEventListener("keydown", k);
      window.removeEventListener("scout:palette", ev);
    };
  }, []);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    // איפוס בסגירה (ולא בפתיחה), כדי שהקלדה מהירה מיד אחרי Ctrl+K לא תימחק
    if (!open) {
      setQ("");
      setSel(0);
      setActs([]);
      return;
    }
    setRecent(readRecent());
    if (token) api<{ id: number; title: string }[]>("/api/write/docs", { token }).then((d) => setDocs(Array.isArray(d) ? d : [])).catch(() => {});
  }, [open, token]);
  // חיפוש פעולות במאגר, עם השהיה קצרה כדי לא לשלוח בקשה על כל אות
  useEffect(() => {
    if (!open) return;
    const n = q.trim();
    if (n.length < 2) {
      setActs([]);
      return;
    }
    let off = false;
    const t = window.setTimeout(() => {
      api<{ results: { id: number; title: string; ageGroup?: string; minutes?: number }[] }>(`/api/search/smart?q=${encodeURIComponent(n)}`)
        .then((r) => !off && setActs((r.results ?? []).slice(0, 6)))
        .catch(() => {});
    }, 220);
    return () => {
      off = true;
      window.clearTimeout(t);
    };
  }, [q, open]);
  const commands: PalItem[] = useMemo(
    () => [
      { id: "c-new", t: "פעולה חדשה", kind: "פקודה", h: "/new" },
      { id: "c-quick", t: "פעולת חירום (10 דקות)", kind: "פקודה", h: "/quick" },
      { id: "c-theme", t: "החלפת מצב כהה / בהיר", kind: "פקודה", run: cycleTheme },
      { id: "c-hc", t: "ניגודיות גבוהה (הדלקה / כיבוי)", kind: "פקודה", run: toggleContrast },
      { id: "c-comfort", t: "אשף נוחות ונגישות", kind: "פקודה", h: "/comfort" },
      { id: "c-print", t: "הדפסת העמוד", kind: "פקודה", run: () => window.setTimeout(() => window.print(), 150) },
      ...(user ? [] : [{ id: "c-login", t: "התחברות", kind: "פקודה", h: "/login" }]),
    ],
    [cycleTheme, toggleContrast, user],
  );
  const items = useMemo<PalItem[]>(() => {
    const n = q.trim();
    const pages: PalItem[] = PAGES.map(([t, h]) => ({ id: "p" + h, t, h, kind: "עמוד" }));
    const mine: PalItem[] = docs.map((d) => ({ id: "d" + d.id, t: d.title || "מסמך ללא שם", h: `/write/${d.id}`, kind: "מסמך שלי" }));
    if (!n) {
      const rec: PalItem[] = recent.map(([h, t]) => ({ id: "r" + h, t: t || h, h, kind: "לאחרונה" }));
      return [...rec, ...commands.slice(0, 4), ...pages].slice(0, 14);
    }
    const hit = (t: string) => t.includes(n);
    const found: PalItem[] = acts.map((a) => ({ id: "a" + a.id, t: a.title, h: `/library/${a.id}`, kind: "פעולה במאגר", hint: [a.ageGroup, a.minutes ? `${a.minutes} דק'` : ""].filter(Boolean).join(" · ") }));
    return [...commands.filter((c) => hit(c.t)), ...pages.filter((p) => hit(p.t)), ...mine.filter((d) => hit(d.t)), ...found].slice(0, 14);
  }, [q, docs, acts, recent, commands]);
  const choose = (i: PalItem | undefined) => {
    if (!i) return;
    setOpen(false);
    if (i.run) i.run();
    else if (i.h) router.push(i.h);
  };
  const cur = Math.min(sel, Math.max(0, items.length - 1));
  return (
    <dialog
      ref={dlg}
      className="cmdk modal"
      aria-label="פלטת פקודות"
      // אירוע close מאוחר מסגירה קודמת לא יסגור פלטה שנפתחה מחדש (הדיאלוג כבר פתוח)
      onClose={(e) => !e.currentTarget.open && setOpen(false)}
      onClick={(e) => e.target === dlg.current && setOpen(false)}
    >
      {open && (
        <div className="cmdk-in">
          <input
            autoFocus
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={items[cur] ? `cmdk-${items[cur].id}` : undefined}
            aria-autocomplete="list"
            aria-label="חיפוש עמוד, פעולה, מסמך או פקודה"
            placeholder="מה מחפשים? (Esc לסגירה)"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(items[cur]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
          <ul id="cmdk-list" role="listbox" aria-label="תוצאות" className="cmdk-list">
            {items.map((i, n) => (
              <li
                key={i.id}
                id={`cmdk-${i.id}`}
                role="option"
                aria-selected={n === cur}
                className={n === cur ? "is-sel" : ""}
                onMouseEnter={() => setSel(n)}
                onClick={() => choose(i)}
              >
                <span className="cmdk-t">{i.t}</span>
                {i.hint && <span className="cmdk-hint">{i.hint}</span>}
                <small className="cmdk-kind">{i.kind}</small>
              </li>
            ))}
          </ul>
          {!items.length && <p className="hint">לא נמצא. אפשר לנסות מילה אחרת, או לחפש במאגר.</p>}
          <p className="cmdk-help hint" aria-hidden="true">
            ↑↓ לבחירה · Enter לפתיחה · Esc לסגירה
          </p>
        </div>
      )}
    </dialog>
  );
}

