"use client";

// לשונית "הורים": ארבעה חלקים בכפתורי בחירה, כדי שהמסך לא יהיה ארוך מדי בטלפון.
import { useState } from "react";
import type { WaSettings, WaStatus } from "@/lib/wa-api";
import { LocalBook, ShortLinks } from "./LocalBook";
import { Newsletter } from "./Newsletter";
import { Parents } from "./Parents";
import { Weekly } from "./Weekly";

const PARTS = [
  { id: "msg", label: "הודעות להורים" },
  { id: "weekly", label: "מה עושים השבוע" },
  { id: "mail", label: "מכתב במייל" },
  { id: "local", label: "מספרים וקישורים" },
] as const;
type PartId = (typeof PARTS)[number]["id"];

export function ParentsHub({ token, settings, status, onSaved }: { token: string; settings: WaSettings; status: WaStatus | null; onSaved: () => void }) {
  const [part, setPart] = useState<PartId>("msg");
  return (
    <div className="wa-stack">
      <ul className="wa79-chips" aria-label="חלקי לשונית ההורים">
        {PARTS.map((p) => (
          <li key={p.id}><button type="button" className="wa79-chip" aria-pressed={part === p.id} onClick={() => setPart(p.id)}>{p.label}</button></li>
        ))}
      </ul>
      {part === "msg" && <Parents token={token} />}
      {part === "weekly" && <Weekly token={token} settings={settings} onSaved={onSaved} />}
      {part === "mail" && <Newsletter token={token} />}
      {part === "local" && (
        <>
          <LocalBook token={token} bridgeBook={status?.bridge.localBook} />
          <ShortLinks token={token} />
        </>
      )}
    </div>
  );
}
