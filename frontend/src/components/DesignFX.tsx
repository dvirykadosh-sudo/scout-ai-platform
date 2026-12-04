"use client";

import { useEffect, useRef } from "react";

/**
 * שכבת אפקטים לכל האתר (שדרוגי עיצוב U001-U018; U005 חשיפה בגלילה ב-CSS מעל Polish.tsx). הכול נוסף מעל העיצוב הקיים ואינו משנה תוכן.
 * מכבד "הפחתת תנועה", מכשירי מגע ומצב ניגודיות גבוהה.
 */
const COLORS = ["#fdba74", "#38bdf8", "#a764ff", "#34d399", "#fde047", "#fb7185", "#ffffff"];
const CARD_SEL = ".card, .activity-card, .method-card, .stage-card";
const TILT_SEL = ".method-card, .video-tile";
const RIPPLE_SEL = ".btn, .chip-btn, .tabs button, .a11y-btn";
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];

type P = { x: number; y: number; vx: number; vy: number; r: number; rot: number; vr: number; c: string; life: number; kind: 0 | 1 };

export default function DesignFX() {
  const barRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLButtonElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const init = (): void | (() => void) => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const cleanups: Array<() => void> = [];
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(t, f as EventListener, o);
      cleanups.push(() => window.removeEventListener(t, f as EventListener));
    };

    /* U011 זמן ביום: צובע את האורורה לפי השעה */
    const setTod = () => {
      const h = new Date().getHours() + new Date().getMinutes() / 60;
      root.dataset.tod = h >= 5 && h < 11 ? "morning" : h >= 11 && h < 16 ? "noon" : h >= 16 && h < 19.5 ? "evening" : "night";
    };
    setTod();
    const todTimer = window.setInterval(setTod, 600000);
    cleanups.push(() => clearInterval(todTimer));

    /* U014 מצב מקלדת: טבעת מיקוד מוגברת רק למי שמנווט במקלדת */
    on("keydown", (e) => { if (e.key === "Tab") root.classList.add("kbd"); });
    on("pointerdown", () => root.classList.remove("kbd"), { passive: true });

    /* U001 פס התקדמות גלילה, U004 חזרה למעלה, U010 פרלקסה לאורורה, U013 כותרת בגלילה */
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        barRef.current?.style.setProperty("--p", String(Math.min(1, y / max)));
        topRef.current?.classList.toggle("is-on", y > 700);
        if (!reduce) root.style.setProperty("--sy", String(Math.round(y * 0.06)));
        root.dataset.scrolled = y > 12 ? "1" : "0";
      });
    };
    on("scroll", onScroll, { passive: true });
    onScroll();

    /* U002 זרקור סמן, U012 זוהר כרטיס, U006 הטיה תלת־ממדית, U007 כפתור מגנטי */
    let tiltEl: HTMLElement | null = null;
    let magEl: HTMLElement | null = null;
    if (fine && !reduce) {
      let sx = 0, sy = 0, sraf = 0;
      on("pointermove", (e) => {
        sx = e.clientX; sy = e.clientY;
        if (!sraf) sraf = requestAnimationFrame(() => {
          sraf = 0;
          const sp = spotRef.current;
          if (sp) { sp.style.transform = `translate3d(${sx - 260}px, ${sy - 260}px, 0)`; sp.classList.add("is-on"); }
        });
        const t = e.target as Element | null;
        const card = t?.closest?.(CARD_SEL) as HTMLElement | null;
        if (card) {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--cx", `${e.clientX - r.left}px`);
          card.style.setProperty("--cy", `${e.clientY - r.top}px`);
        }
        const tilt = t?.closest?.(TILT_SEL) as HTMLElement | null;
        if (tiltEl && tiltEl !== tilt) { tiltEl.style.transform = ""; tiltEl.style.transition = ""; tiltEl = null; }
        if (tilt) {
          const r = tilt.getBoundingClientRect();
          const px = (e.clientX - r.left) / r.width - 0.5;
          const py = (e.clientY - r.top) / r.height - 0.5;
          tilt.style.transition = "transform 0.1s ease-out, box-shadow 0.25s";
          tilt.style.transform = `perspective(900px) rotateX(${(-py * 5).toFixed(2)}deg) rotateY(${(px * 6).toFixed(2)}deg) translateY(-3px)`;
          tiltEl = tilt;
        }
        const mag = t?.closest?.(".btn-primary") as HTMLElement | null;
        if (magEl && magEl !== mag) { magEl.style.translate = ""; magEl = null; }
        if (mag && !(mag as HTMLButtonElement).disabled) {
          const r = mag.getBoundingClientRect();
          const dx = (e.clientX - (r.left + r.width / 2)) * 0.12;
          const dy = (e.clientY - (r.top + r.height / 2)) * 0.18;
          mag.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
          magEl = mag;
        }
      }, { passive: true });
      cleanups.push(() => {
        if (tiltEl) { tiltEl.style.transform = ""; tiltEl.style.transition = ""; }
        if (magEl) magEl.style.translate = "";
      });
    }

    /* U008 קונפטי, U009 ניצנוצים בלחיצה, U015 לחיצה על כוכב בקבוצת הכוכבים */
    let cvs: HTMLCanvasElement | null = null;
    let parts: P[] = [];
    let craf = 0;
    const loop = () => {
      if (!cvs) return;
      const ctx = cvs.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      parts = parts.filter((p) => p.life > 0 && p.y < cvs!.height + 40);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.vy += p.kind ? 0.02 : 0.22; p.vx *= 0.992; p.rot += p.vr; p.life -= p.kind ? 0.022 : 0.006;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        if (p.kind) {
          const s = p.r;
          ctx.beginPath();
          ctx.moveTo(0, -s); ctx.lineTo(s * 0.28, -s * 0.28); ctx.lineTo(s, 0); ctx.lineTo(s * 0.28, s * 0.28);
          ctx.lineTo(0, s); ctx.lineTo(-s * 0.28, s * 0.28); ctx.lineTo(-s, 0); ctx.lineTo(-s * 0.28, -s * 0.28);
          ctx.closePath(); ctx.fill();
        } else {
          ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
        }
        ctx.restore();
      }
      if (parts.length) craf = requestAnimationFrame(loop);
      else { cvs.remove(); cvs = null; craf = 0; }
    };
    const ensureCanvas = () => {
      if (cvs) return;
      cvs = document.createElement("canvas");
      cvs.className = "fx-canvas";
      cvs.setAttribute("aria-hidden", "true");
      cvs.width = window.innerWidth;
      cvs.height = window.innerHeight;
      document.body.appendChild(cvs);
    };
    const confetti = () => {
      if (reduce) return;
      ensureCanvas();
      const w = window.innerWidth;
      for (let i = 0; i < 140; i++) {
        const left = i % 2 === 0;
        parts.push({
          x: left ? -10 : w + 10, y: window.innerHeight * (0.55 + Math.random() * 0.2),
          vx: (left ? 1 : -1) * (5 + Math.random() * 9), vy: -(9 + Math.random() * 10),
          r: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
          c: COLORS[Math.floor(Math.random() * COLORS.length)], life: 1.2 + Math.random() * 0.5, kind: 0,
        });
      }
      if (!craf) craf = requestAnimationFrame(loop);
    };
    const sparkle = (x: number, y: number, n = 14) => {
      if (reduce) return;
      ensureCanvas();
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, v = 1.5 + Math.random() * 3.5;
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, r: 3 + Math.random() * 4, rot: Math.random() * 3, vr: 0.1, c: COLORS[Math.floor(Math.random() * COLORS.length)], life: 1, kind: 1 });
      }
      if (!craf) craf = requestAnimationFrame(loop);
    };
    on("maoz-celebrate" as keyof WindowEventMap, () => confetti());
    on("resize", () => { if (cvs) { cvs.width = window.innerWidth; cvs.height = window.innerHeight; } });

    /* U003 אדוות בלחיצה, U009 ניצנוצים על כפתור ראשי, U015 כוכב בקבוצה */
    on("pointerdown", (e) => {
      const t = e.target as Element | null;
      const star = t?.closest?.(".night-star");
      if (star) {
        const r = star.getBoundingClientRect();
        sparkle(r.left + r.width / 2, r.top + r.height / 2, 18);
        window.dispatchEvent(new Event("maoz-shoot"));
        return;
      }
      const el = t?.closest?.(RIPPLE_SEL) as HTMLElement | null;
      if (!el || (el as HTMLButtonElement).disabled) return;
      if (!reduce) {
        const r = el.getBoundingClientRect();
        const d = Math.max(r.width, r.height) * 2;
        const s = document.createElement("span");
        s.className = "fx-ripple";
        s.style.width = s.style.height = `${d}px`;
        s.style.left = `${e.clientX - r.left - d / 2}px`;
        s.style.top = `${e.clientY - r.top - d / 2}px`;
        el.appendChild(s);
        window.setTimeout(() => s.remove(), 650);
      }
      if (el.classList.contains("btn-primary")) sparkle(e.clientX, e.clientY, 10);
    }, { passive: true });

    /* U016 קוד קונמי: מצב קשת */
    let ki = 0;
    on("keydown", (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      ki = k === KONAMI[ki] ? ki + 1 : k === KONAMI[0] ? 1 : 0;
      if (ki === KONAMI.length) {
        ki = 0;
        root.classList.add("rainbow");
        confetti();
        window.setTimeout(() => root.classList.remove("rainbow"), 12000);
      }
    });

    /* U017 מעבר חלק בין ערכות נושא */
    let animT = 0;
    // שלב 145: המשקיף רואה גם את המחלקה theme-anim שהוא עצמו מוסיף ומסיר, ו-classList.add על מחלקה שכבר קיימת (או classList.remove על מחלקה
    // שאין, כמו kbd בכל לחיצת עכבר) נחשב שינוי מאפיין גם כשהערך זהה. בדפדפן שמיישם את זה לפי התקן המשקיף הפעיל את עצמו בלי הפסקה ותקע את
    // הדף בלחיצה הראשונה. לכן מגיבים רק כשהערכה באמת השתנתה: מחלקות בלי theme-anim ובלי kbd (מצב מקלדת אינו שינוי ערכה), וערכת הצבעים.
    const themeKey = () => `${Array.from(root.classList).filter((c) => c !== "theme-anim" && c !== "kbd").sort().join(" ")}|${root.dataset.palette ?? ""}`;
    let lastTheme = themeKey();
    const mo = new MutationObserver(() => {
      const now = themeKey();
      if (now === lastTheme) return;
      lastTheme = now;
      root.classList.add("theme-anim");
      clearTimeout(animT);
      animT = window.setTimeout(() => root.classList.remove("theme-anim"), 650);
    });
    mo.observe(root, { attributes: true, attributeFilter: ["class", "data-palette"] });
    cleanups.push(() => { mo.disconnect(); clearTimeout(animT); });

    return () => { cleanups.forEach((c) => c()); cancelAnimationFrame(craf); cvs?.remove(); };
    };
    // שלב 131: האפקטים הוויזואליים מתחילים כשהדפדפן פנוי (או אחרי 2.5 שניות), כדי שלא ייכנסו לנתיב הקריטי של טעינת הדף
    let off: void | (() => void);
    let dead = false;
    const go = () => {
      if (!dead) off = init();
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void });
    const id = ric.requestIdleCallback ? ric.requestIdleCallback(go, { timeout: 2500 }) : window.setTimeout(go, 600);
    return () => {
      dead = true;
      if (ric.requestIdleCallback) ric.cancelIdleCallback?.(id);
      else window.clearTimeout(id);
      if (typeof off === "function") off();
    };
  }, []);

  return (
    <>
      <div ref={barRef} className="fx-progress no-print" aria-hidden="true" />
      <div ref={spotRef} className="fx-spot no-print" aria-hidden="true" />
      <button ref={topRef} type="button" className="fx-top no-print" aria-label="חזרה לראש העמוד" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 14l6-6 6 6" /></svg>
      </button>
    </>
  );
}
