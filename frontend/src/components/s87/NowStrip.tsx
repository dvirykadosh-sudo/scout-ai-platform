"use client";

// שלב 87: עמוד הבית לפי השעה והיום: "מה עושים עכשיו". הצעה אחת עד שתיים, בלי לחזור על מה שכרטיס "היום" כבר מראה.
// הכלל: פעולות של צופים הן בדרך כלל בשישי-שבת; באמצע השבוע מתכננים, ערב לפני מכינים, ובלילה רק תזכורת קצרה.
import Link from "next/link";
import { useEffect, useState } from "react";
import { nowFor, type Now } from "@/lib/s87";

export function NowStrip() {
  const [n, setN] = useState<Now | null>(null);
  useEffect(() => setN(nowFor(new Date())), []);
  if (!n) return null;
  return (
    <section className="s87-now no-print" aria-labelledby="s87-now-h">
      <div>
        <h2 id="s87-now-h">{n.title}</h2>
        <p>{n.text}</p>
      </div>
      <Link className="btn btn-primary" href={n.href}>
        {n.cta}
      </Link>
    </section>
  );
}
