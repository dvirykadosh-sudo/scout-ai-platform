import { FlipStages } from "./Depth3DPage";
import { AgeBadge, ageLevel } from "./Polish";
import { KIND_LABELS } from "@/lib/kind-labels";
import { StatPill } from "./v21/StatPill";
import { StatStrip } from "./v21/StatStrip";
import type { Activity } from "@/lib/types";
import { parseParts } from "@/lib/parts";

/** שלב 119: תוכן שלב, וכשיש בו חלקים ממוספרים מציג אותם ככרטיסים עם זמן וציוד. */
export function StageContent({ content }: { content: string }) {
  const parsed = parseParts(content);
  if (!parsed) return <>{content}</>;
  return (
    <>
      {parsed.intro && <p className="part-intro">{parsed.intro}</p>}
      <ol className="part-list">
        {parsed.parts.map((p) => (
          <li key={p.n} className="part-card">
            <div className="part-head">
              <span className="part-n" aria-hidden="true">{p.n}</span>
              <strong className="part-title">{p.title}</strong>
              {p.minutes ? <span className="part-min">{p.minutes} דק'</span> : null}
            </div>
            <p className="part-body">{p.body}</p>
            {p.equipment && <p className="part-eq"><span>ציוד</span> {p.equipment}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}

export function StageTable({ stages }: { stages: Activity["stages"] }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="שלבי הפעולה">
      <table className="stage-table">
        <caption className="sr-only">שלבי הפעולה</caption>
        <thead>
          <tr>
            <th scope="col">זמן / שלב</th>
            <th scope="col">שכבה חינוכית</th>
            <th scope="col">תוכן</th>
          </tr>
        </thead>
        <tbody>
          {stages.map((s) => (
            <tr key={s.name}>
              <th scope="row" data-label="זמן / שלב">
                {s.name}
                <span className="stage-min">{s.minutes} דקות</span>
              </th>
              <td data-label="שכבה חינוכית">{s.layer}</td>
              <td data-label="תוכן" className="stage-content">
                <StageContent content={s.content} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ActivityMeta({ a }: { a: Activity }) {
  const who = a.instructor || a.author;
  return (
    <ul className="chips" aria-label="פרטי הפעולה">
      {a.kind && KIND_LABELS[a.kind] && <li className="chip chip-accent">{KIND_LABELS[a.kind]}</li>}
      <li className="chip">{a.durationMin} דקות</li>
      <AgeBadge grade={a.ageGroup} />
      <li className="chip">{a.groupSize} משתתפים</li>
      <li className="chip">ערך: {a.leadingValue}</li>
      {who && <li className="chip">מאת {who}</li>}
      {a.energeticMode && <li className="chip chip-accent">מצב תנועתי</li>}
      {a.activeScouting && <li className="chip chip-accent">צופיות מעשית</li>}
    </ul>
  );
}

/** שלב 115: חומר רקע מויקיפדיה וסרטונים לנושא. כל הקישורים מגיעים משירות חיצוני, לא מה-AI. */
export function ResearchCard({ research }: { research?: Activity["research"] }) {
  if (!research || (!research.summary && !research.videos.length && !research.searchUrl)) return null;
  const { summary, videos, searchUrl } = research;
  return (
    <section className="research" aria-label="חקירת הנושא">
      <h3>חקירת הנושא</h3>
      {summary && (
        <p>
          {summary.extract.length > 420 ? `${summary.extract.slice(0, 420).trimEnd()}…` : summary.extract}{" "}
          <a href={summary.url} target="_blank" rel="noopener noreferrer">
            להמשך ב{summary.source}: {summary.title}
          </a>
        </p>
      )}
      {videos.length > 0 && (
        <ul className="research-videos">
          {videos.map((v) => (
            <li key={v.url}>
              <a href={v.url} target="_blank" rel="noopener noreferrer" className="video-tile">
                <span className="video-play" aria-hidden="true">▶</span>
                <span className="video-text">
                  <span className="video-title">{v.title}</span>
                  <span className="video-meta">{v.channel ? `${v.channel} · ` : ""}יוטיוב</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p>
        <a href={searchUrl} target="_blank" rel="noopener noreferrer">
          חיפוש סרטונים ביוטיוב על הנושא
        </a>
      </p>
    </section>
  );
}

export function ActivityBody({ a }: { a: Activity }) {
  return (
    <>
      <dl className="facts">
        <div>
          <dt>ציוד</dt>
          <dd>{a.equipment}</dd>
        </div>
        <div className="safety">
          <dt>בטיחות ורגישות</dt>
          <dd>{a.safetyNotes}</dd>
        </div>
      </dl>
      <StageTable stages={a.stages} />
      <FlipStages stages={a.stages} />
      {a.conclusionNote && <p className="conclusion">{a.conclusionNote}</p>}
      <ResearchCard research={a.research} />
    </>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/** The four things a guide checks first, readable at a glance. */
export function ActivityGlance({ a }: { a: Activity }) {
  const noGear = /^(אין|ללא)/.test(a.equipment.trim());
  const cells = [
    { label: "משך", value: `${a.durationMin} דקות`, d: "M12 6v6l4 2M12 21a9 9 0 100-18 9 9 0 000 18z" },
    { label: "גיל", value: a.ageGroup.replace("כיתה ", ""), d: "M17 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M10 10a4 4 0 100-8 4 4 0 000 8zM21 20v-2a4 4 0 00-3-3.9M16 2.1a4 4 0 010 7.8" },
    { label: "ערך", value: a.leadingValue, d: "M12 2l3 7 7 .6-5.3 4.7 1.6 7.2L12 17.8 5.7 21.5l1.6-7.2L2 9.6 9 9z" },
    { label: "ציוד", value: noGear ? "בלי ציוד" : a.equipment, d: "M6 8a6 6 0 0112 0v13H6V8zM9 21v-7h6v7" },
  ];
  return (
    <dl className="glance" aria-label="פרטי הפעולה במבט מהיר">
      {cells.map((c) => (
        <div key={c.label} className={`glance-cell${c.label === "גיל" && ageLevel(a.ageGroup) ? " age-" + ageLevel(a.ageGroup) : ""}`}>
          <dt>
            <Icon d={c.d} />
            <span>{c.label}</span>
          </dt>
          <dd title={c.value}>{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** שלב 69 (V21): פס סטטיסטיקה עם שני כרטיסי Hero בראש הפעולה. לא מודפס. */
export function ActivityStats({ a }: { a: Activity }) {
  const total = a.stages.reduce((s, x) => s + x.minutes, 0) || a.durationMin || 1;
  const sit = a.stages.filter((s) => /דיון|סיכום|שיחה/.test(s.name)).reduce((s, x) => s + x.minutes, 0);
  const noGear = /^(אין|ללא)/.test(a.equipment.trim());
  return (
    <div className="no-print">
      <StatStrip
        label="הפעולה במספרים"
        tiles={[
          { key: "time", hero: "dark", label: "משך הפעולה", value: a.durationMin, sub: `דקות · ${a.stages.length} שלבים`, ring: { value: Math.min(1, Math.max(0, (total - sit) / total)), label: "חלק הזמן בפעילות מעשית ולא בשיחה" } },
          { key: "group", hero: "brand", label: "משתתפים", value: a.groupSize, sub: a.ageGroup },
          { key: "gear", label: "ציוד", value: noGear ? "אין" : "נדרש", sub: noGear ? undefined : a.equipment.length > 60 ? `${a.equipment.slice(0, 57)}...` : a.equipment, pill: noGear ? <StatPill tone="up" srPrefix="יתרון">אפשר להתחיל מיד</StatPill> : undefined },
        ]}
      />
    </div>
  );
}
