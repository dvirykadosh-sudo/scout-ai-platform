"use client";

import { qrDataUrl } from "@/lib/qr";
import { useEffect, useState } from "react";

/** קוד QR לכתובת. נוצר בדפדפן, בלי שירות חיצוני. */
export function Qr({ url, size = 220, label }: { url: string; size?: number; label: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    qrDataUrl(url, { margin: 1, width: size, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } })
      .then((d) => live && setSrc(d))
      .catch(() => live && setSrc(""));
    return () => {
      live = false;
    };
  }, [url, size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img decoding="async" className="q80-qr f78-keep" src={src} width={size} height={size} alt={label} /> : <span className="q80-qr q80-qr-empty" style={{ width: size, height: size }} aria-hidden="true" />;
}
