"use client";

import { useEffect, useRef } from "react";

type Star = { x: number; y: number; r: number; ph: number; sp: number; z: number };
type Fly = { x: number; y: number; vx: number; vy: number; ph: number; r: number };
type Shot = { x: number; y: number; vx: number; vy: number; life: number };

/** רקע חי לכל האתר: כוכבים נוצצים, כוכבים נופלים, גחליליות ואורורה. נעצר בטאב מוסתר, מכבד "הפחתת תנועה". */
export default function LiveBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const init = (): void | (() => void) => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, tick = 0;
    let stars: Star[] = [], flies: Fly[] = [], shots: Shot[] = [];
    let px = 0, py = 0, tx = 0, ty = 0, scrollY = 0;
    let glow = "253,186,116";
    let dark = true;
    let nextShot = 2500;

    const readTheme = () => {
      const el = document.documentElement;
      dark = !el.classList.contains("light") && !el.classList.contains("hc");
      const g = getComputedStyle(el).getPropertyValue("--pal-glow").trim();
      const m = /^#([0-9a-f]{6})$/i.exec(g);
      if (m) {
        const n = parseInt(m[1], 16);
        glow = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
      }
    };

    const build = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const small = w < 700;
      const ns = small ? 70 : 150;
      stars = Array.from({ length: ns }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.random() * 1.3 + 0.3, ph: Math.random() * 6.28,
        sp: Math.random() * 1.6 + 0.4, z: Math.random(),
      }));
      const nf = small ? 14 : 30;
      flies = Array.from({ length: nf }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.18, vy: (Math.random() - 0.5) * 0.14,
        ph: Math.random() * 6.28, r: Math.random() * 1.6 + 1.2,
      }));
    };

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      if (t - last < 33) return; // כ-30 פריימים לשנייה
      const dt = Math.min(t - last, 100);
      last = t;
      if (tick++ % 90 === 0) readTheme();
      ctx.clearRect(0, 0, w, h);
      if (!dark) { drawLight(t); return; }
      px += (tx - px) * 0.04;
      py += (ty - py) * 0.04;
      const sy = scrollY * 0.04;

      for (const s of stars) {
        const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 0.001 * s.sp + s.ph));
        const x = s.x + px * (6 + s.z * 18);
        const y = (s.y + py * (6 + s.z * 18) - sy * (0.4 + s.z) + h * 4) % h;
        ctx.globalAlpha = a * (0.45 + s.z * 0.55);
        ctx.fillStyle = s.z > 0.82 ? `rgb(${glow})` : "#fff";
        ctx.beginPath();
        ctx.arc(x, y, s.r + s.z * 0.5, 0, 6.283);
        ctx.fill();
      }

      for (const f of flies) {
        f.x += f.vx * dt * 0.06 + Math.sin(t * 0.0006 + f.ph) * 0.18;
        f.y += f.vy * dt * 0.06 + Math.cos(t * 0.0005 + f.ph) * 0.14;
        if (f.x < -20) f.x = w + 20; else if (f.x > w + 20) f.x = -20;
        if (f.y < -20) f.y = h + 20; else if (f.y > h + 20) f.y = -20;
        const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(t * 0.0012 + f.ph * 3));
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 9);
        g.addColorStop(0, `rgba(${glow},${0.55 * pulse})`);
        g.addColorStop(1, `rgba(${glow},0)`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(f.x - f.r * 9, f.y - f.r * 9, f.r * 18, f.r * 18);
        ctx.fillStyle = `rgba(255,244,214,${0.5 + 0.5 * pulse})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 0.55, 0, 6.283);
        ctx.fill();
      }

      nextShot -= dt;
      if (nextShot <= 0 && shots.length < 2) {
        nextShot = 4000 + Math.random() * 7000;
        const fromRight = Math.random() < 0.5;
        shots.push({
          x: Math.random() * w * 0.8 + w * 0.1, y: Math.random() * h * 0.35,
          vx: (fromRight ? -1 : 1) * (7 + Math.random() * 4), vy: 3 + Math.random() * 2.5, life: 1,
        });
      }
      shots = shots.filter((s) => s.life > 0);
      for (const s of shots) {
        s.x += s.vx * (dt / 16); s.y += s.vy * (dt / 16); s.life -= dt / 900;
        const len = 90;
        const ex = s.x - s.vx * (len / 10), ey = s.y - s.vy * (len / 10);
        const g = ctx.createLinearGradient(s.x, s.y, ex, ey);
        g.addColorStop(0, `rgba(255,255,255,${Math.max(s.life, 0)})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(ex, ey); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    /** בתצוגה בהירה: בועות צבעוניות שצפות מעלה, עם טבעת וניצנוץ */
    const hues = [glow, "56,189,248", "167,100,255", "52,211,153"];
    const drawLight = (t: number) => {
      flies.forEach((f, i) => {
        f.x += Math.sin(t * 0.0004 + f.ph) * 0.35;
        f.y -= 0.18 + f.r * 0.08;
        if (f.y < -40) { f.y = h + 40; f.x = Math.random() * w; }
        const c = hues[i % hues.length];
        const R = f.r * 11;
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
        g.addColorStop(0, `rgba(${c},0.30)`);
        g.addColorStop(0.7, `rgba(${c},0.10)`);
        g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(f.x, f.y, R, 0, 6.283); ctx.fill();
        ctx.strokeStyle = `rgba(${c},${0.22 + 0.12 * Math.sin(t * 0.002 + f.ph)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(f.x, f.y, R * 0.62, 0, 6.283); ctx.stroke();
      });
    };

    const shootNow = () => {
      for (let i = 0; i < 3; i++) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        shots.push({ x: Math.random() * w * 0.8 + w * 0.1, y: Math.random() * h * 0.3, vx: dir * (8 + Math.random() * 4), vy: 3 + Math.random() * 2.5, life: 1 + i * 0.1 });
      }
    };
    const onMove = (e: PointerEvent) => {
      tx = e.clientX / w - 0.5;
      ty = e.clientY / h - 0.5;
    };
    const onScroll = () => { scrollY = window.scrollY; };
    const onResize = () => { build(); if (reduce) paintStatic(); };
    const paintStatic = () => {
      readTheme();
      ctx.clearRect(0, 0, w, h);
      if (!dark) return;
      for (const s of stars) {
        ctx.globalAlpha = 0.5 * (0.4 + s.z * 0.6);
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    readTheme();
    build();
    if (reduce) {
      paintStatic();
    } else {
      raf = requestAnimationFrame(frame);
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    window.addEventListener("resize", onResize);
    window.addEventListener("maoz-shoot", shootNow);
    return () => {
      window.removeEventListener("maoz-shoot", shootNow);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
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
    <div className="live-bg" aria-hidden="true">
      <div className="live-aurora live-aurora-a" />
      <div className="live-aurora live-aurora-b" />
      <div className="live-aurora live-aurora-c" />
      <canvas ref={ref} className="live-canvas" />
    </div>
  );
}
