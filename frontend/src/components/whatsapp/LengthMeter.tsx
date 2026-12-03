"use client";

// מונה אורך: פס מול היעד המומלץ לקהל, ומשפט ברור (לא רק צבע) שמסביר אם ההודעה ארוכה מדי. אלה המלצות ולא איסורים, חוץ ממגבלת האתר.
import { lengthInfo } from "@/lib/wa79";
import type { Audience } from "@/lib/wa-api";

export function LengthMeter({ text, audience = "parents" }: { text: string; audience?: Audience }) {
  const info = lengthInfo(text, audience);
  const scale = Math.max(info.target.max * 1.15, info.chars);
  const fill = Math.min(100, (info.chars / scale) * 100);
  const ideal = (info.target.ideal / scale) * 100;
  return (
    <div className="wa79-meter" data-status={info.status}>
      <div className="wa79-meter-bar" aria-hidden="true">
        <div className="wa79-meter-fill" style={{ width: `${fill}%` }} />
        <div className="wa79-meter-ideal" style={{ insetInlineStart: `${ideal}%` }} />
      </div>
      <p className="wa79-meter-text" role="status">{info.text}</p>
      {info.chars > 0 && <p className="wa79-meter-sub">{info.words} מילים · {info.lines} שורות · קריאה של כ-{info.readSec} שניות</p>}
    </div>
  );
}
