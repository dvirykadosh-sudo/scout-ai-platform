"use client";

// שלב 78: לוח "שטח ובטיחות" בתוך מצב השטח. כל כלי נפתח בנפרד ונבנה רק כשפותחים אותו, כדי שהדף יישאר קל בטלפון.
// ספירת הראש תמיד פעילה (כדי שתזכיר לספור גם כשהחלון סגור) ונפתחת מעצמה כשספירה מתעכבת.
import { useState, type ReactNode } from "react";
import { Contacts } from "./Contacts";
import { Declarations } from "./Declarations";
import { Departure } from "./Departure";
import { EventLog } from "./EventLog";
import { Headcount } from "./Headcount";
import { MeetingPoint } from "./MeetingPoint";
import { Sun } from "./Sun";
import { Water } from "./Water";
import { Weather78 } from "./Weather78";

function Tool({ title, children, open, onToggle }: { title: string; children: ReactNode; open?: boolean; onToggle?: (v: boolean) => void }) {
  const [seen, setSeen] = useState(false);
  return (
    <details
      className="f69-tool"
      {...(open !== undefined ? { open } : {})}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open;
        if (o) setSeen(true);
        onToggle?.(o);
      }}
    >
      <summary>{title}</summary>
      {(seen || open) && children}
    </details>
  );
}

export function Field78Panel() {
  const [headOpen, setHeadOpen] = useState(false);
  return (
    <section className="field-toolbox f78-panel no-print" aria-labelledby="f78-h">
      <h2 id="f78-h" className="field-walkie-h">
        שטח ובטיחות
      </h2>
      <Tool title="נקודת מפגש וקישור מיקום זמני לצוות">
        <MeetingPoint />
      </Tool>
      <details className="f69-tool" open={headOpen} onToggle={(e) => setHeadOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>ספירת ראש ושעות ספירה</summary>
        <Headcount onLate={() => setHeadOpen(true)} />
      </details>
      <Tool title="אישור יציאה לשטח (רשימת בדיקה וחתימה)">
        <Departure />
      </Tool>
      <Tool title="מזג אוויר והתראת חום או גשם">
        <Weather78 />
      </Tool>
      <Tool title="מחשבון מים (הערכה)">
        <Water />
      </Tool>
      <Tool title="זריחה ושקיעה (בלי קליטה)">
        <Sun />
      </Tool>
      <Tool title="יומן אירועים וסיכום בקול">
        <EventLog />
      </Tool>
      <Tool title="מספרי קשר לחירום (להדפסה בלבד)">
        <Contacts />
      </Tool>
      <Tool title="הצהרות הורים">
        <Declarations />
      </Tool>
    </section>
  );
}
