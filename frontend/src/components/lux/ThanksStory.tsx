"use client";

// שלב 79: כרטיס "תודה וסיכום" לסטורי (9:16), לצד כרטיס ההזמנה. נבנה בדפדפן בלבד. בכרטיס אין שמות או תמונות של חניכים.
// נקודות הסיכום מתמלאות מסיכום הפעולה אם יש, ותמיד אפשר לערוך אותן.
import { useCallback, useEffect, useRef, useState } from "react";
import { whenText } from "@/lib/invite";
import { drawThanks, MAX_BULLETS } from "@/lib/story79";
import type { Activity } from "@/lib/types";
import { useToast } from "../Providers";
import { Field } from "../ui";

const loadImg = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });

/** משפטים קצרים מתוך סיכום חופשי: עד שלוש נקודות, כל אחת עד 90 תווים. */
export function bulletsFrom(note: string | null | undefined): string[] {
  const parts = String(note ?? "")
    .split(/\n+|(?<=[.!?])\s+/u)
    .map((s) => s.replace(/^[\-•*\d.)\s]+/u, "").trim())
    .filter((s) => s.length >= 3);
  return parts.slice(0, MAX_BULLETS).map((s) => (s.length > 90 ? `${s.slice(0, 87).trimEnd()}…` : s));
}

export function ThanksStory({ a, color, logoSrc }: { a: Activity; color: string; logoSrc: string }) {
  const toast = useToast();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [f, setF] = useState(() => ({
    title: a.title,
    thanks: "תודה שהייתם איתנו!",
    date: "",
    b1: bulletsFrom(a.conclusionNote)[0] ?? "",
    b2: bulletsFrom(a.conclusionNote)[1] ?? "",
    b3: bulletsFrom(a.conclusionNote)[2] ?? "",
    closing: "נתראה בפעולה הבאה",
  }));
  const [drawn, setDrawn] = useState(false);
  const [scale, setScale] = useState(1);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      const el = canvas.current;
      if (!el) return;
      const logo = await loadImg(logoSrc);
      if (!live) return;
      try {
        await document.fonts?.ready;
      } catch {
        /* ignore */
      }
      setScale(
        drawThanks(el, {
          title: f.title,
          thanks: f.thanks,
          when: whenText({ date: f.date, time: "" }),
          bullets: [f.b1, f.b2, f.b3],
          closing: f.closing,
          color,
          tribe: a.tribe || "שבט מעוז",
          logo,
          fontFamily: getComputedStyle(document.body).fontFamily || "Arial, sans-serif",
        }),
      );
      setDrawn(true);
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [f, color, logoSrc, a.tribe]);

  const blob = useCallback(
    () =>
      new Promise<Blob | null>((resolve) => {
        const el = canvas.current;
        if (!el) return resolve(null);
        try {
          el.toBlob((b) => resolve(b), "image/png");
        } catch {
          resolve(null);
        }
      }),
    [],
  );
  const download = async () => {
    const b = await blob();
    if (!b) return toast("לא הצלחנו לייצר את התמונה. נסו בלי הלוגו או בדפדפן אחר", { kind: "error" });
    const u = URL.createObjectURL(b);
    const el = document.createElement("a");
    el.href = u;
    el.download = "thanks-story.png";
    document.body.appendChild(el);
    el.click();
    el.remove();
    window.setTimeout(() => URL.revokeObjectURL(u), 20_000);
  };
  const share = async () => {
    const b = await blob();
    const file = b ? new File([b], "thanks-story.png", { type: "image/png" }) : null;
    const text = `${f.thanks}\n${f.title}`;
    try {
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
      else {
        await navigator.clipboard.writeText(text);
        toast("השיתוף הישיר לא נתמך כאן. הטקסט הועתק, והתמונה אפשר להוריד", { kind: "info" });
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("השיתוף נכשל. אפשר להוריד את התמונה", { kind: "error" });
    }
  };

  return (
    <div className="story71" role="group" aria-label="כרטיס תודה וסיכום לסטורי">
      <div className="story71-form card glass no-print">
        <p className="hint">כרטיס אנכי (9:16) לשיתוף אחרי הפעולה: תודה להורים ולחניכים, ושלוש נקודות על מה שעשינו. בתמונה אין שמות או תמונות של חניכים.</p>
        <div className="form-grid">
          <Field label="כותרת" htmlFor="th-title" className="span-2">
            <input id="th-title" value={f.title} maxLength={80} onChange={set("title")} />
          </Field>
          <Field label="משפט תודה" htmlFor="th-thanks" className="span-2">
            <input id="th-thanks" value={f.thanks} maxLength={100} onChange={set("thanks")} />
          </Field>
          <Field label="תאריך הפעולה" htmlFor="th-date">
            <input id="th-date" type="date" value={f.date} onChange={set("date")} />
          </Field>
          <Field label="משפט סיום" htmlFor="th-closing">
            <input id="th-closing" value={f.closing} maxLength={70} onChange={set("closing")} />
          </Field>
          <Field label="מה עשינו (1)" htmlFor="th-b1" className="span-2" hint={a.conclusionNote ? "מולא מסיכום הפעולה. אפשר לערוך." : undefined}>
            <input id="th-b1" value={f.b1} maxLength={90} onChange={set("b1")} />
          </Field>
          <Field label="מה עשינו (2)" htmlFor="th-b2" className="span-2">
            <input id="th-b2" value={f.b2} maxLength={90} onChange={set("b2")} />
          </Field>
          <Field label="מה עשינו (3)" htmlFor="th-b3" className="span-2">
            <input id="th-b3" value={f.b3} maxLength={90} onChange={set("b3")} />
          </Field>
        </div>
        {scale < 0.7 && <p className="warn-box" role="status">הטקסט ארוך, והכרטיס הוקטן כדי שייכנס. קצרו משפטים כדי שיהיה קריא יותר.</p>}
        <div className="story71-actions">
          <button type="button" className="btn btn-primary" onClick={download} disabled={!drawn}>
            הורדת תמונה (PNG)
          </button>
          <button type="button" className="btn" onClick={share} disabled={!drawn}>
            שיתוף
          </button>
        </div>
        <p className="hint">אפשר להעלות את כרטיס ההזמנה לפני הפעולה ואת כרטיס התודה אחריה, באותו עיצוב וצבע.</p>
      </div>

      <figure className="story71-preview no-print">
        <canvas ref={canvas} className="story71-canvas" width={1080} height={1920} role="img" aria-label={`תצוגה מקדימה של כרטיס התודה: ${f.title}`} />
        <figcaption className="hint">תצוגה מוקטנת. הקובץ שיורד הוא 1080×1920.</figcaption>
      </figure>
    </div>
  );
}
