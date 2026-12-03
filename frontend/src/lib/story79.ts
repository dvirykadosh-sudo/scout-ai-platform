// שלב 79: כרטיס סטורי "תודה וסיכום" (9:16, 1080×1920) אחרי פעולה. רץ בדפדפן בלבד, בלי ספריות ציור ובלי שליחה לשרת.
// בכרטיס אין שמות של חניכים ואין תמונות שלהם: רק שם הפעולה, תודה ועד שלוש נקודות על מה שעשינו.
import { backdrop, wrapLines } from "./invite";
import { SAFE_BOTTOM, STORY_H, STORY_W } from "./story";

export interface ThanksOptions {
  title: string;
  thanks: string;
  /** תאריך מוצג (כבר מעוצב), או ריק */
  when: string;
  /** עד שלוש נקודות "מה עשינו" */
  bullets: string[];
  closing: string;
  color: string;
  tribe: string;
  logo: HTMLImageElement | null;
  fontFamily: string;
}
export const SAFE_TOP = 230;
export const MAX_BULLETS = 3;

const rr = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
};

function paint(c: CanvasRenderingContext2D, o: ThanksOptions, k: number): number {
  const font = (w: number, size: number) => `${w} ${Math.round(size * k)}px ${o.fontFamily}`;
  const cx = STORY_W / 2;
  const maxW = STORY_W - 200;
  const g = c.createLinearGradient(0, 0, 0, STORY_H);
  g.addColorStop(0, backdrop(o.color, 0.4));
  g.addColorStop(0.55, backdrop(o.color, 0.2));
  g.addColorStop(1, backdrop(o.color, 0.5));
  c.fillStyle = g;
  c.fillRect(0, 0, STORY_W, STORY_H);
  c.fillStyle = "rgba(255,255,255,0.07)";
  c.beginPath();
  c.arc(STORY_W * 0.05, 360, 330, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.arc(STORY_W * 0.96, 1480, 420, 0, Math.PI * 2);
  c.fill();

  c.direction = "rtl";
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fff";
  let y = SAFE_TOP - 15;

  if (o.logo) {
    const s = 110 * k;
    c.save();
    rr(c, cx - s / 2, y, s, s, 24 * k);
    c.clip();
    c.fillStyle = "rgba(255,255,255,0.95)";
    c.fillRect(cx - s / 2, y, s, s);
    const f = Math.min(s / o.logo.naturalWidth, s / o.logo.naturalHeight) * 0.86;
    const w = o.logo.naturalWidth * f;
    const h = o.logo.naturalHeight * f;
    c.drawImage(o.logo, cx - w / 2, y + (s - h) / 2, w, h);
    c.restore();
    y += s + 24 * k;
  }
  c.fillStyle = "#fff";
  c.font = font(800, 42);
  c.fillText(o.tribe || "שבט מעוז", cx, y + 34 * k);
  y += 74 * k;

  c.font = font(800, 36);
  const tag = "תודה וסיכום";
  const tw = c.measureText(tag).width + 80 * k;
  rr(c, cx - tw / 2, y, tw, 66 * k, 33 * k);
  c.fillStyle = "rgba(255,255,255,0.18)";
  c.fill();
  c.fillStyle = "#fff";
  c.fillText(tag, cx, y + 45 * k);
  y += 66 * k + 38 * k;

  let size = 100;
  let lines: string[] = [];
  for (; size >= 54; size -= 4) {
    c.font = font(800, size);
    const r = wrapLines((t) => c.measureText(t).width, o.title, maxW, 3);
    lines = r.lines;
    if (!r.cut) break;
  }
  c.font = font(800, size);
  lines.forEach((l, i) => c.fillText(l, cx, y + size * k * 0.9 + i * size * k * 1.15));
  y += lines.length * size * k * 1.15 + 16 * k;

  if (o.when.trim()) {
    c.font = font(600, 38);
    c.fillStyle = "rgba(255,255,255,0.85)";
    c.fillText(o.when.trim(), cx, y + 36 * k);
    y += 62 * k;
  }
  if (o.thanks.trim()) {
    c.font = font(700, 46);
    c.fillStyle = "#fff";
    const r = wrapLines((t) => c.measureText(t).width, o.thanks, maxW, 3);
    r.lines.forEach((l, i) => c.fillText(l, cx, y + 44 * k + i * 60 * k));
    y += r.lines.length * 60 * k + 26 * k;
  }

  const bullets = o.bullets.map((b) => b.trim()).filter(Boolean).slice(0, MAX_BULLETS);
  if (bullets.length) {
    const cardW = STORY_W - 160;
    c.font = font(700, 40);
    const wrapped = bullets.map((b) => wrapLines((t) => c.measureText(t).width, b, cardW - 170, 2).lines);
    const cardH = 120 * k + wrapped.reduce((a, l) => a + l.length * 52 * k + 24 * k, 0) - 24 * k;
    rr(c, 80, y, cardW, cardH, 40 * k);
    c.fillStyle = "rgba(255,255,255,0.15)";
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.35)";
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = "rgba(255,255,255,0.78)";
    c.font = font(800, 32);
    c.fillText("מה עשינו", cx, y + 56 * k);
    let ry = y + 96 * k;
    for (const ls of wrapped) {
      c.font = font(700, 40);
      c.fillStyle = "#fff";
      // כתובית מימין (RTL): הנקודה בצד ימין והטקסט משמאלה
      c.textAlign = "right";
      ls.forEach((l, i) => c.fillText(l, STORY_W - 80 - 70 * k, ry + 38 * k + i * 52 * k));
      c.beginPath();
      c.arc(STORY_W - 80 - 36 * k, ry + 24 * k, 9 * k, 0, Math.PI * 2);
      c.fillStyle = "#fff";
      c.fill();
      c.textAlign = "center";
      ry += ls.length * 52 * k + 24 * k;
    }
    y += cardH + 36 * k;
  }

  if (o.closing.trim()) {
    c.font = font(700, 44);
    c.fillStyle = "#fff";
    const r = wrapLines((t) => c.measureText(t).width, o.closing, maxW, 2);
    r.lines.forEach((l, i) => c.fillText(l, cx, y + 44 * k + i * 58 * k));
    y += r.lines.length * 58 * k + 20 * k;
  }
  return y;
}

/** מצייר את כרטיס התודה. אם התוכן ארוך, מקטין בהדרגה עד שהכול נכנס באזור הבטיחות (עד 1690 מלמטה). מחזיר את קנה המידה שנבחר. */
export function drawThanks(canvas: HTMLCanvasElement, o: ThanksOptions): number {
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const c = canvas.getContext("2d");
  if (!c) return 1;
  let used = 1;
  for (const k of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) {
    c.save();
    const bottom = paint(c, o, k);
    c.restore();
    used = k;
    if (bottom <= SAFE_BOTTOM) break;
  }
  return used;
}
