"use client";

import { FlipBookModal } from "./Depth3D2";
import { EmptyArt, KindIcon } from "./Polish";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, downloadBooklet, errorMessage, storageGet, storageSet } from "@/lib/api";
import { BG_THRESHOLD, readyJobs, startBookletJob, waitAndDownload } from "@/lib/x90";
import { AGE_GROUPS, METHODS } from "@/lib/constants";
import { KIND_LABELS } from "@/lib/kind-labels";
import { useFavorites } from "@/lib/favorites";
import type { Activity, ListResponse } from "@/lib/types";
import { ActivityActions } from "./ActivityActions";
import { ActivityGlance } from "./ActivityView";
import { LibrarySearchHints } from "./LibrarySearchHints";
import { useAuth, useToast } from "./Providers";
import { ACCESS_FILTERS, MAX_ACCESS_FILTERS, type SavedSearchRow } from "@/lib/lab74";
import { Field, Skeleton } from "./ui";
import { RecentlyViewed, SmartFallback, VoiceSearchButton } from "./Discover54";
import { PosterThumb } from "./lux/Poster";
import { LibraryStats } from "./v21/LibraryStats";
import { FieldChip } from "./h145/FieldEvidence";

const PAGE_SIZE = 6;
const SAVED_KEY = "scout.savedSearches";

interface Adv {
  energetic: boolean;
  scouting: boolean;
  lightGear: boolean;
  minSize: string;
  maxSize: string;
  author: string;
  access: string[];
  /** שלב 145: רק פעולות שנבדקו בשטח (שלוש הפעלות לפחות משני מדריכים) */
  field: boolean;
}
// שלב 135: מדריך שיודע כמה זמן יש לו בוחר טווח בלחיצה אחת, במקום למלא שני שדות מספרים
const TIME_PRESETS = [
  { label: "עד 20 דקות", min: "", max: "20" },
  { label: "עד 30 דקות", min: "", max: "30" },
  { label: "30 עד 45", min: "30", max: "45" },
  { label: "45 עד 60", min: "45", max: "60" },
  { label: "שעה ויותר", min: "60", max: "" },
  { label: "מסע: 90 דקות ומעלה", min: "90", max: "" },
];
const NO_ADV: Adv = { energetic: false, scouting: false, lightGear: false, minSize: "", maxSize: "", author: "", access: [], field: false };
const ACCESS_CHOICES = ACCESS_FILTERS.filter((x) => x.id !== "lightGear");
const ACCESS_IDS = new Set(ACCESS_FILTERS.map((x) => x.id));
interface Saved {
  name: string;
  qs: string;
}

export function Library() {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [age, setAge] = useState("");
  const [method, setMethod] = useState("");
  const [kind, setKind] = useState("");
  const [minD, setMinD] = useState("");
  const [maxD, setMaxD] = useState("");
  // שלב 143: ריק = ברירת המחדל של השרת: לפי התאמה כשיש חיפוש חופשי, ואחרת מהחדש לישן
  const [sort, setSort] = useState("");
  const [wide, setWide] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [favOnly, setFavOnly] = useState(false);
  const [stack, setStack] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  useEffect(() => { try { setStack(localStorage.getItem("scout.stack") === "1"); } catch {} }, []);
  const [minRating, setMinRating] = useState("");
  const [adv, setAdv] = useState<Adv>(NO_ADV);
  const [hydrated, setHydrated] = useState(false);
  const [suggest, setSuggest] = useState<string[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [remote, setRemote] = useState<SavedSearchRow[] | null>(null);
  const { token } = useAuth();
  const [saveName, setSaveName] = useState("");
  const [picked, setPicked] = useState<{ id: number; title: string }[]>([]);
  const [bookTitle, setBookTitle] = useState("חוברת פעולות");
  const [bookBusy, setBookBusy] = useState(false);
  const toast = useToast();
  const { ids: favIds } = useFavorites();
  const favKey = favIds.join(",");

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  // טעינת מסננים מהכתובת (קישור שמור או שיתוף), ורשימת החיפושים השמורים
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    applyParams(sp);
    try {
      const list = JSON.parse(storageGet(SAVED_KEY) ?? "[]");
      if (Array.isArray(list)) setSaved(list.filter((x) => x && typeof x.name === "string" && typeof x.qs === "string").slice(0, 8));
    } catch {
      /* ignore */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, age, method, kind, minD, maxD, sort, wide, favOnly, minRating, adv]);

  // השלמה אוטומטית של החיפוש החופשי
  useEffect(() => {
    if (debouncedQ.length < 2) {
      setSuggest([]);
      return;
    }
    let live = true;
    api<{ text: string }[]>(`/api/search/suggest?q=${encodeURIComponent(debouncedQ)}`)
      .then((r) => live && setSuggest(r.map((x) => x.text)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [debouncedQ]);

  useEffect(() => {
    if (!hydrated) return;
    const ctrl = new AbortController();
    const p = filterParams();
    p.set("page", String(page));
    p.set("pageSize", String(PAGE_SIZE));
    if (favOnly) {
      if (!favKey) {
        setData({ items: [], total: 0, page: 1, pageSize: PAGE_SIZE });
        setLoading(false);
        return;
      }
      p.set("ids", favKey.split(",").slice(0, 100).join(","));
    }
    setLoading(true);
    api<ListResponse>(`/api/activities?${p}`, { signal: ctrl.signal })
      .then((d) => {
        setData(d);
        setError("");
        setLoading(false);
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(errorMessage(e));
        setLoading(false);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, debouncedQ, age, method, kind, minD, maxD, sort, wide, page, reloadKey, favOnly, favKey, minRating, adv]);

  // הכתובת תמיד משקפת את המסננים, כך שאפשר לשמור או לשלוח קישור לחיפוש
  useEffect(() => {
    if (!hydrated) return;
    const qs = filterParams().toString();
    const base = window.location.pathname;
    window.history.replaceState(null, "", qs ? `${base}?${qs}` : base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, debouncedQ, age, method, kind, minD, maxD, sort, wide, minRating, adv]);

  function filterParams() {
    const p = new URLSearchParams();
    if (sort) p.set("sort", sort);
    if (debouncedQ) p.set("q", debouncedQ);
    if (wide && debouncedQ) p.set("wide", "1");
    if (age) p.set("age", age);
    if (method) p.set("method", method);
    if (kind) p.set("kind", kind);
    if (minD) p.set("minDuration", minD);
    if (maxD) p.set("maxDuration", maxD);
    if (minRating) p.set("minRating", minRating);
    if (adv.energetic) p.set("energetic", "1");
    if (adv.scouting) p.set("scouting", "1");
    if (adv.lightGear) p.set("lightGear", "1");
    if (adv.access.length) p.set("access", adv.access.join(","));
    if (adv.minSize) p.set("minSize", adv.minSize);
    if (adv.maxSize) p.set("maxSize", adv.maxSize);
    if (adv.author.trim()) p.set("author", adv.author.trim());
    if (adv.field) p.set("field", "1");
    return p;
  }
  function applyParams(sp: URLSearchParams) {
    const g = (k: string) => sp.get(k) ?? "";
    setQ(g("q"));
    setDebouncedQ(g("q"));
    setAge(g("age"));
    setMethod(g("method"));
    setKind(g("kind"));
    setMinD(g("minDuration"));
    setMaxD(g("maxDuration"));
    setMinRating(g("minRating"));
    // "relevance" ו"new" בלי חיפוש הן ברירות המחדל של השרת, ולכן נשארות ריקות
    const so = g("sort");
    setSort(so === "relevance" || (so === "new" && !g("q")) ? "" : so);
    setWide(g("wide") === "1");
    setAdv({ energetic: g("energetic") === "1", scouting: g("scouting") === "1", lightGear: g("lightGear") === "1", minSize: g("minSize"), maxSize: g("maxSize"), author: g("author"), access: g("access").split(",").filter((x) => ACCESS_IDS.has(x)).slice(0, MAX_ACCESS_FILTERS), field: g("field") === "1" });
  }
  // חיפושים שמורים בחשבון: נטענים מהשרת, וחיפושים שנשמרו קודם בדפדפן עוברים אליו פעם אחת
  const loadRemote = useCallback(async () => {
    if (!token) return;
    try {
      let local: Saved[] = [];
      try {
        const l = JSON.parse(storageGet(SAVED_KEY) ?? "[]");
        if (Array.isArray(l)) local = l.filter((x) => x && typeof x.name === "string" && typeof x.qs === "string").slice(0, 8);
      } catch {
        /* ignore */
      }
      if (local.length) {
        await api("/api/me/saved-searches/import", { method: "POST", token, body: { items: local } });
        storageSet(SAVED_KEY, "[]");
        setSaved([]);
      }
      setRemote(await api<SavedSearchRow[]>("/api/me/saved-searches", { token, cache: "no-store" }));
    } catch {
      setRemote(null);
    }
  }, [token]);
  useEffect(() => {
    if (!hydrated) return;
    if (token) void loadRemote();
    else setRemote(null);
  }, [hydrated, token, loadRemote]);

  const saveSearch = async () => {
    const name = saveName.trim();
    const qs = filterParams().toString();
    if (!name) return toast("תנו שם לחיפוש כדי לשמור אותו", { kind: "error" });
    if (!qs) return toast("אין מסננים לשמירה", { kind: "error" });
    if (token && remote) {
      try {
        await api("/api/me/saved-searches", { method: "POST", token, body: { name, qs } });
        setSaveName("");
        toast("החיפוש נשמר בחשבון", { kind: "success" });
        await loadRemote();
      } catch (e) {
        toast(errorMessage(e), { kind: "error" });
      }
      return;
    }
    const next = [{ name, qs }, ...saved.filter((x) => x.name !== name)].slice(0, 8);
    setSaved(next);
    storageSet(SAVED_KEY, JSON.stringify(next));
    setSaveName("");
    toast("החיפוש נשמר", { kind: "success" });
  };
  const removeSaved = (name: string) => {
    const next = saved.filter((x) => x.name !== name);
    setSaved(next);
    storageSet(SAVED_KEY, JSON.stringify(next));
  };
  const removeRemote = async (row: SavedSearchRow) => {
    try {
      await api(`/api/me/saved-searches/${row.id}`, { method: "DELETE", token });
      setRemote((l) => (l ? l.filter((x) => x.id !== row.id) : l));
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const openRemote = (row: SavedSearchRow) => {
    applyParams(new URLSearchParams(row.qs));
    if (row.fresh > 0) {
      setRemote((l) => (l ? l.map((x) => (x.id === row.id ? { ...x, fresh: 0 } : x)) : l));
      void api(`/api/me/saved-searches/${row.id}/seen`, { method: "POST", token, body: {} }).catch(() => {});
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast("הקישור לחיפוש הועתק", { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק את הקישור", { kind: "error" });
    }
  };
  const advCount = [adv.energetic, adv.scouting, adv.lightGear, adv.minSize, adv.maxSize, adv.author.trim(), adv.access.length > 0].filter(Boolean).length;

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const hasFilters = !!(q || age || method || kind || minD || maxD || favOnly || minRating || advCount || adv.field);
  // חיפוש חדש מתחיל מההתאמות הטובות בלבד
  const changeQ = (v: string) => {
    setQ(v);
    setWide(false);
  };
  const clear = () => {
    setQ("");
    setWide(false);
    setAge("");
    setMethod("");
    setKind("");
    setMinD("");
    setMaxD("");
    setFavOnly(false);
    setMinRating("");
    setAdv(NO_ADV);
  };
  const isPicked = (id: number) => picked.some((x) => x.id === id);
  const togglePick = (a: Activity) => setPicked((l) => (l.some((x) => x.id === a.id) ? l.filter((x) => x.id !== a.id) : l.length >= 40 ? l : [...l, { id: a.id, title: a.title }]));
  const makeBooklet = async () => {
    setBookBusy(true);
    try {
      const name = bookTitle.trim() || "חוברת פעולות";
      if (token && picked.length > BG_THRESHOLD) {
        // שלב 90: חוברת גדולה נבנית ברקע. אפשר להמשיך לעבוד, ותגיע גם הודעה כשהיא מוכנה
        const id = await startBookletJob(picked.map((x) => x.id), name, token);
        toast(`מפיקים חוברת של ${picked.length} פעולות ברקע. ההורדה תתחיל כשהיא מוכנה.`, { kind: "info" });
        await waitAndDownload(id, token, name);
      } else await downloadBooklet(picked.map((x) => x.id), name);
      toast("החוברת ירדה", { kind: "success" });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setBookBusy(false);
  };

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("focus") === "1") document.getElementById("f-q")?.focus();
  }, []);
  // שלב 90: חוברת שהופקה ברקע ומחכה להורדה
  useEffect(() => {
    if (!token) return;
    readyJobs(token)
      .then((list) => {
        for (const j of list.slice(0, 2)) toast(`החוברת "${j.title}" (${j.count} פעולות) מוכנה`, { kind: "success", action: { label: "הורדה", onClick: () => void waitAndDownload(j.id, token, j.title).catch((e) => toast(errorMessage(e), { kind: "error" })) } });
      })
      .catch(() => {});
  }, [token, toast]);

  return (
    <>
      <nav className="tool-links no-print" aria-label="כלים נוספים">
        <Link className="btn btn-small" href="/library/import">
          ייבוא מקבצי Word
        </Link>
        <Link className="btn btn-small" href="/kits">
          ערכות מוכנות
        </Link>
        <Link className="btn btn-small" href="/icebreakers">
          משחקי היכרות
        </Link>
        <Link className="btn btn-small" href="/plan">
          תכנון תקופתי
        </Link>
      </nav>
      <RecentlyViewed />
      <form className="card glass filters" role="search" aria-label="חיפוש וסינון פעולות" onSubmit={(e) => e.preventDefault()}>
        <div className="time-presets" role="group" aria-label="כמה זמן יש לך">
          <span className="time-presets-label">כמה זמן יש לך?</span>
          {TIME_PRESETS.map((t) => {
            const on = minD === t.min && maxD === t.max;
            return (
              <button
                key={t.label}
                type="button"
                className={`btn btn-small${on ? " btn-primary" : ""}`}
                aria-pressed={on}
                onClick={() => {
                  setMinD(on ? "" : t.min);
                  setMaxD(on ? "" : t.max);
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="form-grid filters-grid">
          <Field label="חיפוש חופשי" htmlFor="f-q" className="span-2">
            <input id="f-q" type="search" list="f-q-list" value={q} onChange={(e) => changeQ(e.target.value)} placeholder="שם פעולה, ערך, או משפט חופשי: פעולה על אחריות לכיתה ז" />
            <VoiceSearchButton onText={changeQ} />
            <datalist id="f-q-list">
              {suggest.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          <Field label="שכבת גיל" htmlFor="f-age">
            <select id="f-age" value={age} onChange={(e) => setAge(e.target.value)}>
              <option value="">הכול</option>
              {AGE_GROUPS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="שיטה" htmlFor="f-method">
            <select id="f-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">הכול</option>
              {METHODS.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
            </select>
          </Field>
          <Field label="סוג פעולה" htmlFor="f-kind">
            <select id="f-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">הכול</option>
              {Object.entries(KIND_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="משך מינימלי (דקות)" htmlFor="f-min">
            <input id="f-min" type="number" min={1} value={minD} onChange={(e) => setMinD(e.target.value)} />
          </Field>
          <Field label="משך מקסימלי (דקות)" htmlFor="f-max">
            <input id="f-max" type="number" min={1} value={maxD} onChange={(e) => setMaxD(e.target.value)} />
          </Field>
          <Field label="מיון" htmlFor="f-sort">
            <select id="f-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="">{debouncedQ ? "התאמה לחיפוש" : "החדשות ביותר"}</option>
              {debouncedQ && <option value="new">החדשות ביותר</option>}
              <option value="duration">לפי משך</option>
              <option value="title">לפי שם</option>
              <option value="rating">לפי דירוג</option>
              <option value="popular">הכי מופעלות</option>
              <option value="field">הכי נבדקו בשטח</option>
            </select>
          </Field>
          <Field label="דירוג מינימלי" htmlFor="f-rating">
            <select id="f-rating" value={minRating} onChange={(e) => setMinRating(e.target.value)}>
              <option value="">הכול</option>
              <option value="3">3 כוכבים ומעלה</option>
              <option value="4">4 כוכבים ומעלה</option>
            </select>
          </Field>
          <div className="field filters-clear">
            <label className="check">
              <input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} />
              <span>מועדפים בלבד</span>
            </label>
          </div>
          <div className="field filters-clear">
            <label className="check">
              <input type="checkbox" checked={adv.field} onChange={(e) => setAdv({ ...adv, field: e.target.checked })} />
              <span>נבדקו בשטח בלבד</span>
            </label>
          </div>
          {hasFilters && (
            <div className="field filters-clear">
              <button type="button" className="btn" onClick={clear}>
                ניקוי סינון
              </button>
            </div>
          )}
        </div>
        <details className="adv-filters" open={advCount > 0}>
          <summary>סינון מתקדם{advCount > 0 ? ` (${advCount} פעילים)` : ""}</summary>
          <div className="form-grid filters-grid">
            <div className="field filters-clear">
              <label className="check">
                <input type="checkbox" checked={adv.energetic} onChange={(e) => setAdv({ ...adv, energetic: e.target.checked })} />
                <span>תנועתית בלבד</span>
              </label>
            </div>
            <div className="field filters-clear">
              <label className="check">
                <input type="checkbox" checked={adv.scouting} onChange={(e) => setAdv({ ...adv, scouting: e.target.checked })} />
                <span>עם זמן צופיות מעשי</span>
              </label>
            </div>
            <div className="field filters-clear">
              <label className="check">
                <input type="checkbox" checked={adv.lightGear} onChange={(e) => setAdv({ ...adv, lightGear: e.target.checked })} />
                <span>ציוד קל (עד פריט אחד)</span>
              </label>
            </div>
            <fieldset className="field filters-access span-2">
              <legend>נגישות (עד {MAX_ACCESS_FILTERS})</legend>
              {ACCESS_CHOICES.map((t) => {
                const on = adv.access.includes(t.id);
                return (
                  <label key={t.id} className="check">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && adv.access.length >= MAX_ACCESS_FILTERS}
                      onChange={() => setAdv({ ...adv, access: on ? adv.access.filter((x) => x !== t.id) : [...adv.access, t.id] })}
                    />
                    <span>{t.label}</span>
                  </label>
                );
              })}
            </fieldset>
            <Field label="גודל קבוצה מינימלי" htmlFor="f-smin">
              <input id="f-smin" type="number" min={1} max={200} value={adv.minSize} onChange={(e) => setAdv({ ...adv, minSize: e.target.value })} />
            </Field>
            <Field label="גודל קבוצה מקסימלי" htmlFor="f-smax">
              <input id="f-smax" type="number" min={1} max={200} value={adv.maxSize} onChange={(e) => setAdv({ ...adv, maxSize: e.target.value })} />
            </Field>
            <Field label="מחבר/ת או מדריך/ה" htmlFor="f-author">
              <input id="f-author" value={adv.author} maxLength={60} onChange={(e) => setAdv({ ...adv, author: e.target.value })} />
            </Field>
          </div>
        </details>
        <div className="saved-searches">
          <div className="inline-form">
            <Field label="שם לחיפוש הנוכחי" htmlFor="f-save-name">
              <input id="f-save-name" value={saveName} maxLength={40} onChange={(e) => setSaveName(e.target.value)} />
            </Field>
            <button type="button" className="btn" onClick={() => void saveSearch()}>
              שמירת החיפוש
            </button>
            <button type="button" className="btn" onClick={copyLink}>
              העתקת קישור לחיפוש
            </button>
          </div>
          {remote && remote.length > 0 && (
            <ul className="chip-list" aria-label="חיפושים שמורים בחשבון">
              {remote.map((x) => (
                <li key={x.id}>
                  <button type="button" className="btn btn-small" onClick={() => openRemote(x)}>
                    {x.name}
                    {x.fresh > 0 && <span className="pill pill-ok saved-fresh"> {x.fresh > 9 ? "9+" : x.fresh} חדשות</span>}
                  </button>
                  <button type="button" className="icon-btn" aria-label={`מחיקת החיפוש השמור ${x.name}`} onClick={() => void removeRemote(x)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!remote && saved.length > 0 && (
            <ul className="chip-list" aria-label="חיפושים שמורים">
              {saved.map((x) => (
                <li key={x.name}>
                  <button type="button" className="btn btn-small" onClick={() => applyParams(new URLSearchParams(x.qs))}>
                    {x.name}
                  </button>
                  <button type="button" className="icon-btn" aria-label={`מחיקת החיפוש השמור ${x.name}`} onClick={() => removeSaved(x.name)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>

      <p className="count" role="status" aria-live="polite">
        {loading ? "טוען..." : data ? (data.total === 1 ? "נמצאה פעולה אחת" : `נמצאו ${data.total} פעולות`) : ""}
      </p>

      {data?.search && !loading && !favOnly && <LibrarySearchHints info={data.search} total={data.total} wide={wide} onQuery={changeQ} onWide={setWide} />}

      {data && !loading && <LibraryStats items={data.items} total={data.total} />}

      {error && (
        <div className="error-box" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={reload}>
            ניסיון חוזר
          </button>
        </div>
      )}

      {loading && !data && <Skeleton lines={5} />}

      {data && data.items.length === 0 && !loading && debouncedQ.length >= 2 && !favOnly && !data.search?.didYouMean && !data.search?.suggest.length && <SmartFallback q={debouncedQ} onPick={changeQ} />}
      {data && data.items.length === 0 && !loading && (
        <div className="card empty">
          <EmptyArt />
          <p>{favOnly && !favKey ? "עדיין לא סימנתם פעולות כמועדפות. לחצו על 'הוספה למועדפים' בכל פעולה." : "לא נמצאו פעולות שמתאימות לחיפוש."}</p>
          {hasFilters ? (
            <button type="button" className="btn" onClick={clear}>
              ניקוי סינון
            </button>
          ) : (
            <Link className="btn btn-primary" href="/">
              יצירת פעולה חדשה
            </Link>
          )}
        </div>
      )}

      <p className="no-print">
        <button type="button" className="btn btn-small" aria-pressed={stack} onClick={() => { setStack(!stack); try { localStorage.setItem("scout.stack", stack ? "0" : "1"); } catch {} }}>
          {stack ? "תצוגת רשימה" : "תצוגת ערימה"}
        </button>
      </p>
      <ul className={`list${stack ? " stacked" : ""}`} aria-busy={loading}>
        {data?.items.map((a: Activity) => (
          <li key={a.id} className="card glass activity-card">
            {a.kind && KIND_LABELS[a.kind] && (
              <p className="kind-line">
                <span className="chip chip-accent"><KindIcon kind={a.kind} /> {KIND_LABELS[a.kind]}</span>
              </p>
            )}
            <PosterThumb a={a} />
            <h2 className="card-title">
              <Link href={`/library/${a.id}`}>{a.title}</Link>
            </h2>
            {a.field?.level === "tested" && (
              <p className="field-line">
                <FieldChip f={a.field} />
              </p>
            )}
            <ActivityGlance a={a} />
            {a.snippet && <p className="snippet">…{a.snippet}…</p>}
            {a.matchedVia && a.matchedVia.length > 0 && debouncedQ && <p className="hint matched-via">נמצא גם דרך: {a.matchedVia.join(", ")}</p>}
            {a.tags.length > 0 && (
              <ul className="tags" aria-label="תגיות">
                {a.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            <label className="check pick">
              <input type="checkbox" checked={isPicked(a.id)} onChange={() => togglePick(a)} />
              <span>הוספה לחוברת</span>
            </label>
            <ActivityActions activity={a} onChanged={reload} compact />
          </li>
        ))}
      </ul>

      {data && pages > 1 && (
        <nav className="pager" aria-label="עימוד">
          <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            הקודם
          </button>
          <span>
            עמוד {page} מתוך {pages}
          </span>
          <button type="button" className="btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            הבא
          </button>
        </nav>
      )}
      {picked.length > 0 && (
        <section className="booklet-bar glass" aria-label="חוברת פעולות">
          <p>
            <strong>{picked.length}</strong> פעולות נבחרו לחוברת Word (ואם נבחרו 2–3, אפשר גם להשוות)
          </p>
          <label className="sr-only" htmlFor="book-title">
            שם החוברת
          </label>
          <input id="book-title" value={bookTitle} maxLength={80} onChange={(e) => setBookTitle(e.target.value)} />
          <button type="button" className="btn btn-primary" onClick={makeBooklet} disabled={bookBusy}>
            {bookBusy ? "יוצר..." : "הורדת חוברת"}
          </button>
          <button type="button" className="btn" onClick={() => setBookOpen(true)}>
            עיון כספר
          </button>
          {picked.length >= 2 && picked.length <= 3 && (
            <Link className="btn" href={`/compare?ids=${picked.map((x) => x.id).join(",")}`}>
              השוואה
            </Link>
          )}
          <button type="button" className="btn" onClick={() => setPicked([])}>
            ניקוי בחירה
          </button>
          <FlipBookModal open={bookOpen} onClose={() => setBookOpen(false)} title={bookTitle} picks={picked} />
        </section>
      )}
    </>
  );
}
