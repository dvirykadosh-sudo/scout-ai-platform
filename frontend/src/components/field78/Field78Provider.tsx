"use client";

// שלב 78: מצב משותף של "שטח ובטיחות": יומן אירועים מקומי, חיבור לחדר הצוות (שידור התראות), התראות נכנסות, וערכים משותפים (טמפרטורה, נקודה).
// היומן נשמר במכשיר בלבד, ל-3 ימים לכל היותר. ההתראות לצוות הן מסוגים קבועים, בלי שמות ובלי טקסט חופשי.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, storageGet, storageSet } from "@/lib/api";
import { LOG_KEY, addLog, parseLog, type Coord, type LogEntry, type LogKind } from "@/lib/field78";
import { buzz, removeLocal, uid } from "./store";

export type AlertKind = "incident" | "all_clear" | "headcount_mismatch" | "departed";
export interface Incoming {
  kind: AlertKind;
  at: number;
}
export interface RoomLink {
  code: string;
  cid: string;
}

interface Ctx {
  activityId: number;
  title: string;
  entries: LogEntry[];
  log: (kind: LogKind, text: string) => void;
  clearLog: () => void;
  room: RoomLink | null;
  setRoom: (r: RoomLink | null) => void;
  /** שולח התראה לחדר הצוות. "no-room" אם אין חדר מחובר. */
  sendAlert: (kind: AlertKind) => Promise<"sent" | "no-room" | "failed">;
  /** מסופק לחדר הצוות: התראה שהגיעה ממדריך אחר */
  onIncoming: (d: Incoming, fromHello?: boolean) => void;
  incoming: Incoming | null;
  notice: string;
  dismissIncoming: () => void;
  dismissNotice: () => void;
  /** חלון האירוע פתוח (משותף כדי שגם הפס העליון יוכל לפתוח אותו) */
  incidentOpen: boolean;
  setIncidentOpen: (v: boolean) => void;
  mine: boolean;
  setMine: (v: boolean) => void;
  tempC: number | null;
  setTempC: (n: number | null) => void;
  coord: Coord | null;
  setCoord: (c: Coord | null) => void;
}

const C = createContext<Ctx | null>(null);

/** null מחוץ למצב שטח (למשל כשהרכיב משותף עם עמוד אחר). */
export const useField78Optional = (): Ctx | null => useContext(C);
export function useField78(): Ctx {
  const c = useContext(C);
  if (!c) throw new Error("useField78 חייב לרוץ בתוך Field78Provider");
  return c;
}

const NOTICE: Record<AlertKind, string> = {
  incident: "מדריך בצוות דיווח על אירוע",
  all_clear: "האירוע הסתיים",
  headcount_mismatch: "מדריך בצוות דיווח על ספירה לא תואמת",
  departed: "הקבוצה יצאה לדרך: נחתם אישור יציאה",
};

export function Field78Provider({ activityId, title, ring, children }: { activityId: number; title: string; ring?: () => void; children: ReactNode }) {
  const key = `${LOG_KEY}.${activityId}`;
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [room, setRoomState] = useState<RoomLink | null>(null);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [notice, setNotice] = useState("");
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [mine, setMine] = useState(false);
  const [tempC, setTempC] = useState<number | null>(null);
  const [coord, setCoord] = useState<Coord | null>(null);
  const roomRef = useRef<RoomLink | null>(null);
  const ringRef = useRef(ring);
  ringRef.current = ring;

  // קריאת היומן השמור, עם ניקוי רשומות ישנות
  useEffect(() => {
    setEntries(parseLog(storageGet(key), Date.now()));
  }, [key]);

  const log = useCallback(
    (kind: LogKind, text: string) => {
      const now = Date.now();
      setEntries((prev) => {
        const next = addLog(prev, { id: uid(), at: now, kind, text }, now);
        storageSet(key, JSON.stringify(next));
        return next;
      });
    },
    [key],
  );
  const clearLog = useCallback(() => {
    setEntries([]);
    removeLocal(key);
  }, [key]);

  const setRoom = useCallback((r: RoomLink | null) => {
    roomRef.current = r;
    setRoomState(r);
  }, []);

  const sendAlert = useCallback<Ctx["sendAlert"]>(async (kind) => {
    const r = roomRef.current;
    if (!r) return "no-room";
    try {
      await api(`/api/field/rooms/${r.code}/incident`, { method: "POST", body: { cid: r.cid, kind } });
      return "sent";
    } catch {
      return "failed";
    }
  }, []);

  const onIncoming = useCallback(
    (d: Incoming, fromHello = false) => {
      if (d.kind === "incident") {
        setIncoming(d);
        if (!fromHello) {
          buzz([400, 150, 400, 150, 400]);
          ringRef.current?.();
        }
        log("incident", fromHello ? "בחדר יש אירוע פתוח (דווח על ידי מדריך אחר)" : "מדריך אחר בצוות דיווח על אירוע");
      } else if (d.kind === "all_clear") {
        setIncoming(null);
        log("all_clear", "האירוע הסתיים (דווח על ידי מדריך אחר)");
      } else if (d.kind === "headcount_mismatch") {
        buzz([300, 120, 300]);
        log("count", "מדריך אחר דיווח על ספירה לא תואמת");
      } else if (d.kind === "departed") {
        log("departure", "מדריך אחר חתם על אישור יציאה");
      }
      setNotice(`${NOTICE[d.kind]}, בשעה ${new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" }).format(new Date(d.at))}`);
    },
    [log],
  );

  // הודעת צוות רגילה נעלמת מעצמה אחרי 20 שניות. אירוע פתוח נשאר עד סיום או "הבנתי".
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 20_000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const value = useMemo<Ctx>(
    () => ({ activityId, title, entries, log, clearLog, room, setRoom, sendAlert, onIncoming, incoming, notice, dismissIncoming: () => (setIncoming(null), setNotice("")), dismissNotice: () => setNotice(""), incidentOpen, setIncidentOpen, mine, setMine, tempC, setTempC, coord, setCoord }),
    [activityId, title, entries, log, clearLog, room, setRoom, sendAlert, onIncoming, incoming, notice, incidentOpen, mine, tempC, coord],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}
