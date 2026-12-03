import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { heavyJobs } from "./perf88-core.js";
import { MIDOT } from "./shared/constants.js";
import { fadeWatermark } from "./watermark.js";
import { bar, designFooter, designHeader, designPage } from "./design.js";

const FONT = { ascii: "Arial", hAnsi: "Arial", cs: "Arial", eastAsia: "Arial" };
const PURPLE = "5D2FA3";
const DARK = "1E1245";

const run = (text, o = {}) => new TextRun({ text: String(text ?? ""), rightToLeft: true, font: FONT, ...o });

// Every paragraph is bidirectional; START = right edge in an RTL paragraph.
const para = (children, o = {}) =>
  new Paragraph({
    bidirectional: true,
    alignment: AlignmentType.START,
    spacing: { after: 120, line: 300 },
    ...o,
    children: Array.isArray(children) ? children : [run(children)],
  });

/** Multi-line text (lines separated by \n) as separate RTL paragraphs inside a cell. */
const lines = (text, o = {}) =>
  String(text ?? "")
    .split("\n")
    .map((l) => para(l, { spacing: { after: 80, line: 276 }, ...o }));

const line = { style: BorderStyle.SINGLE, size: 4, color: "8E6BD1" };
const borders = { top: line, bottom: line, left: line, right: line };

function cell(children, width, { head = false, fill = PURPLE } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders,
    verticalAlign: head ? VerticalAlign.CENTER : VerticalAlign.TOP,
    shading: head ? { type: ShadingType.CLEAR, fill, color: "auto" } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children,
  });
}

const meta = (k, v, color = PURPLE) => para([run(`${k}: `, { bold: true, color }), run(v)], { spacing: { after: 60 } });

/** Exact header format required: [מדריך] . [פעולה] + [שבט] ו-[גדוד] */
export function docTitle(a) {
  const instructor = a.instructor || a.author || "";
  const tail = a.battalion ? `${a.tribe} ו-${a.battalion}` : a.tribe;
  return `${instructor} . ${a.title} + ${tail}`;
}

/** אפשרויות עיצוב (סטודיו הייצוא): theme, eco, wm, logoAlign, accent (צבע שבט בהקס, למשל "5B21B6") */
export function exportOpts(q = {}) {
  const num = (x) => (x === undefined || x === "" || !Number.isFinite(Number(x)) ? undefined : Math.min(1, Math.max(0, Number(x))));
  return {
    theme: ["classic", "purple", "blue"].includes(q.theme) ? q.theme : undefined,
    eco: q.eco === "1" || q.eco === true,
    wm: num(q.wm),
    logoAlign: ["left", "center", "right"].includes(q.logo) ? q.logo : "center",
    accent: /^[0-9a-fA-F]{6}$/.test(String(q.accent ?? "")) ? String(q.accent).toUpperCase() : undefined,
  };
}

function activityBlocks(a, o = {}) {
  const accent = o.accent || PURPLE;
  const heading = (text) => bar(text, { o, color: o.accent });
  const W = [1900, 2000, 6006]; // sum = A4 width (11906) - 2 x 1000 margin
  const head = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: ["זמן / שלב", "שכבה חינוכית", "תוכן"].map((t, i) =>
      cell([para([run(t, { bold: true, color: "FFFFFF" })], { spacing: { after: 0 } })], W[i], { head: true, fill: accent }),
    ),
  });
  const body = a.stages.map(
    (s) =>
      new TableRow({
        cantSplit: true,
        children: [
          cell([para([run(s.name, { bold: true })], { spacing: { after: 40 } }), para(`${s.minutes} דקות`)], W[0]),
          cell([para(s.layer)], W[1]),
          cell(lines(s.content), W[2]),
        ],
      }),
  );
  return [
    para([run(docTitle(a), { bold: true, size: 34, color: DARK })], { alignment: AlignmentType.CENTER, spacing: { after: 240 }, heading: HeadingLevel.HEADING_1 }),
    meta("תאריך", new Date().toLocaleDateString("he-IL"), accent),
    meta("שכבת גיל", a.ageGroup, accent),
    meta("גודל קבוצה", String(a.groupSize), accent),
    meta("משך הפעולה", `${a.durationMin} דקות`, accent),
    meta("ערך מוביל", a.leadingValue, accent),
    meta("ציוד", a.equipment, accent),
    meta("בטיחות ורגישות", a.safetyNotes, accent),
    heading("מבנה הפעולה"),
    new Table({
      visuallyRightToLeft: true,
      width: { size: W.reduce((x, y) => x + y, 0), type: WidthType.DXA },
      columnWidths: W,
      rows: [head, ...body],
    }),
    heading("סיכום וקישור למידות הצופה"),
    para(a.conclusionNote || ""),
    para([run(`${MIDOT.d.label}: `, { bold: true, color: accent }), run(MIDOT.d.text)]),
    para([run(`${MIDOT.h.label}: `, { bold: true, color: accent }), run(MIDOT.h.text)]),
  ];
}

const pageProps = (o = {}) => ({ page: designPage(o) });
const headerFor = (o = {}) => designHeader(null, o);
const footerFor = (a, o = {}) => designFooter(a?.tribe || "שבט מעוז", o);
// שלב 86: שפת המסמך עברית (בדיקת איות והקראה נכונה), וסגנונות כותרת שקטים: הכותרות נשארות בעיצוב שלנו,
// אבל Word, קוראי מסך וייצוא ל-PDF מזהים אותן ככותרות (ניווט, תוכן עניינים וסימניות).
const HE = { value: "he-IL", bidirectional: "he-IL" };
// שלב 90: אותם סגנונות לכל סוגי המסמכים (פעולה, חוברת, מסמך מהעורך, דף הכנה): שפה, גופן וכותרות
export const wordStyles = (size = 22) => ({
  default: { document: { run: { font: FONT, size, rightToLeft: true, language: HE } } },
  paragraphStyles: [
    { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, rightToLeft: true, language: HE }, paragraph: { outlineLevel: 0, keepNext: true } },
    { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, rightToLeft: true, language: HE }, paragraph: { outlineLevel: 1, keepNext: true } },
  ],
});
const docStyles = {
  default: { document: { run: { font: FONT, size: 22, rightToLeft: true, language: HE } } },
  paragraphStyles: [
    { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, rightToLeft: true, language: HE }, paragraph: { outlineLevel: 0, keepNext: true } },
    { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, rightToLeft: true, language: HE }, paragraph: { outlineLevel: 1, keepNext: true } },
  ],
};

export async function buildDocx(a, o = {}) {
  // שלב 88: בניית Word היא עבודה כבדה. עד 2 במקביל, ועד 10 בתור; מעבר לזה 503 עם "נסו שוב"
  return heavyJobs(async () => fadeWatermark(await buildDocxRaw(a, o)));
}
async function buildDocxRaw(a, o = {}) {
  const doc = new Document({
    creator: "מחולל פעולות - שבט מעוז",
    title: a.title,
    description: `פעולה: ${a.title}`,
    subject: a.leadingValue || "פעולה",
    styles: docStyles,
    sections: [{ properties: pageProps(o), headers: headerFor(o), footers: footerFor(a, o), children: activityBlocks(a, o) }],
  });
  return Packer.toBuffer(doc);
}

/** One Word file with a cover, a contents list and every activity on its own page. */
export async function buildBookletDocx(activities, title = "") {
  return heavyJobs(() => buildBookletDocxRaw(activities, title));
}
async function buildBookletDocxRaw(activities, title = "") {
  const tribe = activities[0]?.tribe || "שבט מעוז";
  const name = title || `חוברת פעולות - ${tribe}`;
  const total = activities.reduce((s, a) => s + a.durationMin, 0);
  const cover = [
    para([run(name, { bold: true, size: 56, color: DARK })], { alignment: AlignmentType.CENTER, spacing: { before: 2600, after: 400 }, heading: HeadingLevel.HEADING_1 }),
    para([run(tribe, { size: 32, color: PURPLE })], { alignment: AlignmentType.CENTER, spacing: { after: 300 } }),
    para([run(`${activities.length} פעולות, בסך הכול ${total} דקות`, { size: 26 })], { alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
    para([run(new Date().toLocaleDateString("he-IL"), { size: 24, color: "7A6AA8" })], { alignment: AlignmentType.CENTER }),
  ];
  const contents = [
    bar("תוכן העניינים"),
    ...activities.map((a, i) => para([run(`${i + 1}. ${a.title}`, { bold: true }), run(`  |  ${a.ageGroup}  |  ${a.durationMin} דקות  |  ערך: ${a.leadingValue}`)], { spacing: { after: 100 } })),
  ];
  const doc = new Document({
    creator: "מחולל פעולות - שבט מעוז",
    title: name,
    styles: docStyles,
    sections: [
      { properties: pageProps(), headers: headerFor(), footers: footerFor({ tribe }), children: [...cover] },
      { properties: pageProps(), headers: headerFor(), footers: footerFor({ tribe }), children: contents },
      ...activities.map((a) => ({ properties: pageProps(), headers: headerFor(), footers: footerFor(a), children: activityBlocks(a) })),
    ],
  });
  return fadeWatermark(await Packer.toBuffer(doc));
}
