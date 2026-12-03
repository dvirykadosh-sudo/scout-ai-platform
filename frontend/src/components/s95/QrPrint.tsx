"use client";
// שלב 95: קוד QR להדפסה לכתובת האתר, או לדף ההצטרפות של מדריכים חדשים. נוצר בדפדפן, בלי שירות חיצוני.
import { useEffect, useState } from "react";
import { Qr } from "../quiz80/Qr";

const TARGETS: [string, string, string][] = [["home", "דף הבית", "/"], ["new", "מדריכים חדשים", "/new"], ["library", "מאגר הפעולות", "/library"]];

export function QrPrint() {
  const [origin, setOrigin] = useState("");
  const [key, setKey] = useState("home");
  useEffect(() => setOrigin(window.location.origin), []);
  const t = TARGETS.find((x) => x[0] === key) ?? TARGETS[0]!;
  const url = origin + t[2];
  return (
    <section className="card glass qr95" aria-labelledby="qr95-h">
      <h2 id="qr95-h" className="section-title">
        לאן הקוד מוביל
      </h2>
      <div role="radiogroup" aria-label="יעד הקוד" className="actions no-print">
        {TARGETS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={k === key} className={k === key ? "btn btn-primary" : "btn"} onClick={() => setKey(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="qr95-sheet" style={{ textAlign: "center", margin: "16px 0" }}>
        {origin ? <Qr url={url} size={260} label={`קוד QR ל${t[1]}`} /> : null}
        <p dir="ltr" style={{ wordBreak: "break-all" }}>
          {url}
        </p>
        <p>מחולל פעולות | שבט מעוז</p>
      </div>
      <div className="actions no-print">
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          הדפסה
        </button>
      </div>
    </section>
  );
}
