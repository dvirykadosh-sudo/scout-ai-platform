"use client";

// שלב 77: תמונת פריט. התמונה נדחסת בדפדפן (צד ארוך עד 320 פיקסלים, WebP או JPEG) לפני ההעלאה,
// והצפייה בה עוברת עם כותרת התחברות, כי תמונת פריט אינה ציבורית.
import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";
import { fitSize } from "@/lib/cb77";

const MAX_BYTES = 70 * 1024;
const cache = new Map<string, string>();

export function ItemPhoto({ id, v, token, size = 56, alt = "" }: { id: number; v: string | null; token: string | null; size?: number; alt?: string }) {
  const key = `${id}:${v ?? ""}`;
  const [, bump] = useState(0);
  const [failed, setFailed] = useState("");
  const src = cache.get(key) ?? "";

  useEffect(() => {
    if (!v || !token || cache.has(key)) return;
    let live = true;
    fetch(`${API_URL}/api/cupboard/items/${id}/photo`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("photo"))))
      .then((b) => {
        if (cache.size > 120) cache.clear();
        cache.set(key, URL.createObjectURL(b));
        if (live) bump((n) => n + 1);
      })
      .catch(() => live && setFailed(key));
    return () => {
      live = false;
    };
  }, [id, v, token, key]);

  const box = { width: size, height: size } as const;
  if (!v || failed === key || !src) return <span className="cb77-photo cb77-photo-empty" style={box} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img decoding="async" loading="lazy" className="cb77-photo" style={box} src={src} alt={alt} width={size} height={size} />;
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));

/** דוחס תמונה שנבחרה (מהגלריה או מהמצלמה) לגודל קטן. זורק הודעה בעברית אם אי אפשר. */
export async function compressPhoto(file: File): Promise<Blob> {
  if (!/^image\//.test(file.type)) throw new Error("בחרו קובץ תמונה");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("לא הצלחנו לקרוא את התמונה. נסו תמונה בפורמט JPG או PNG");
  }
  const { w, h } = fitSize(bmp.width, bmp.height, 320);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("הדפדפן לא מצליח לעבד תמונות");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  for (const q of [0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
    let b = await toBlob(canvas, "image/webp", q);
    if (!b || b.type !== "image/webp") b = await toBlob(canvas, "image/jpeg", q);
    if (b && b.size <= MAX_BYTES) return b;
  }
  throw new Error("התמונה מורכבת מדי גם אחרי הדחיסה. נסו תמונה פשוטה יותר");
}

export async function uploadPhoto(id: number, blob: Blob, token: string): Promise<void> {
  const r = await fetch(`${API_URL}/api/cupboard/items/${id}/photo`, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "application/octet-stream" }, body: blob });
  if (!r.ok) {
    let msg = "העלאת התמונה נכשלה";
    try {
      msg = ((await r.json()) as { error?: { message?: string } }).error?.message ?? msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
}
