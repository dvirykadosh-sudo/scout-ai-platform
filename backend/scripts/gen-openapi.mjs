// שלב 66 (ממצא 84): מפת ה-API נוצרת מהנתיבים שרשומים בפועל בשרת, כך שהיא לא מתיישנת.
// הרצה מהשורש: npm run docs:api   (כותב את docs/openapi.json)
// זה מיפוי של נתיבים, שיטות ופרמטרים בנתיב. תיאור שדות הגוף נמצא בסכמות ה-zod ב-backend/src/validate.js.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { createApp } = await import("../src/app.js");
const { openDb } = await import("../src/db.js");
const { createMailer } = await import("../src/email.js");

const db = openDb(":memory:");
const app = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }) });

/** @type {Map<string, Set<string>>} */
const routes = new Map();
const walk = (stack, prefix = "") => {
  for (const layer of stack) {
    if (layer.route) {
      const p = prefix + layer.route.path;
      for (const m of Object.keys(layer.route.methods)) {
        if (!routes.has(p)) routes.set(p, new Set());
        routes.get(p).add(m);
      }
    } else if (layer.handle?.stack) walk(layer.handle.stack, prefix);
  }
};
walk(app.router.stack);

// שלב 90: ה-API הציבורי (/api/v1) מתועד ידנית: אסימון אישי, מגבלת קצב, פרמטרים ומבנה התשובה
const V1 = {
  "/api/v1/activities": { summary: "רשימת פעולות (שפורסמו, ושלי)", parameters: [{ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, { name: "after", in: "query", description: "עימוד בסמן: המזהה האחרון שהתקבל (next מהתשובה הקודמת)", schema: { type: "integer" } }], response: { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Activity" } }, next: { type: "integer", nullable: true } } } },
  "/api/v1/activities/{id}": { summary: "פעולה אחת", response: { $ref: "#/components/schemas/Activity" } },
  "/api/v1/me/schedule": { summary: "היומן שלי מתאריך (ברירת מחדל: היום)", parameters: [{ name: "from", in: "query", schema: { type: "string", format: "date" } }], response: { type: "array", items: { type: "object", properties: { id: { type: "integer" }, activityId: { type: "integer", nullable: true }, title: { type: "string", nullable: true }, date: { type: "string" }, time: { type: "string", nullable: true }, durationMin: { type: "integer", nullable: true }, groupLabel: { type: "string", nullable: true } } } } },
};
const tagOf = (p) => (p.split("/")[2] || "root").replace(/[^a-z0-9-]/gi, "") || "root";
const paths = {};
for (const [p, methods] of [...routes].sort(([a], [b]) => a.localeCompare(b))) {
  const oaPath = p.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
  const params = [...p.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
  paths[oaPath] = {};
  for (const m of [...methods].sort()) {
    const admin = oaPath.startsWith("/api/admin/");
    const v1 = V1[oaPath];
    if (v1 && m === "get") {
      paths[oaPath][m] = {
        tags: ["v1"],
        summary: v1.summary,
        description: "קריאה בלבד. כותרת: Authorization: Token smz_... (נוצר באזור האישי). עד 60 קריאות בדקה לאסימון; מעבר לזה 429 עם Retry-After.",
        security: [{ PersonalToken: [] }],
        parameters: [...params, ...(v1.parameters ?? [])],
        responses: { 200: { description: "הצלחה", content: { "application/json": { schema: v1.response } } }, 401: { $ref: "#/components/responses/Auth" }, 404: { description: "לא נמצא" }, 429: { description: "יותר מדי קריאות" } },
      };
      continue;
    }
    paths[oaPath][m] = {
      tags: [tagOf(oaPath)],
      ...(params.length ? { parameters: params } : {}),
      ...(admin ? { description: "לאדמין בלבד." } : {}),
      responses: { 200: { $ref: "#/components/responses/Ok" }, 400: { $ref: "#/components/responses/Bad" }, 401: { $ref: "#/components/responses/Auth" } },
    };
  }
}
const doc = {
  openapi: "3.0.3",
  info: { title: "מחולל פעולות, שבט מעוז", version: "66", description: "מפת הנתיבים שנוצרה אוטומטית מהשרת (backend/scripts/gen-openapi.mjs). שגיאות מוחזרות כ-{error:{code,message,fields?}}." },
  paths,
  components: {
    responses: { Ok: { description: "הצלחה" }, Bad: { description: "קלט לא תקין" }, Auth: { description: "נדרשת התחברות" } },
    securitySchemes: { PersonalToken: { type: "apiKey", in: "header", name: "Authorization", description: "Token smz_..." } },
    schemas: {
      Activity: { type: "object", properties: { id: { type: "integer" }, title: { type: "string" }, ageGroup: { type: "string" }, durationMin: { type: "integer" }, leadingValue: { type: "string" }, kind: { type: "string", nullable: true }, tags: { type: "array", items: { type: "string" } }, methods: { type: "array", items: { type: "string" } }, stages: { type: "array", items: { type: "object", properties: { name: { type: "string" }, minutes: { type: "integer" }, layer: { type: "string" }, content: { type: "string" } } } }, equipment: { type: "string" }, safetyNotes: { type: "string" }, updatedAt: { type: "string" } } },
    },
  },
};
// דוגמאות אמיתיות (backend/scripts/capture-openapi-examples.mjs) מוצמדות לנתיבים התואמים
const exFile = path.join(root, "backend/scripts/openapi-examples.json");
if (fs.existsSync(exFile)) {
  for (const e of JSON.parse(fs.readFileSync(exFile, "utf8"))) {
    const [m, p0] = e.key.split(" ");
    const op = paths[p0.replace(/:([A-Za-z0-9_]+)/g, "{$1}")]?.[m.toLowerCase()];
    if (!op) continue;
    const prev = op.responses[e.status] ?? { description: e.label ?? "הצלחה" };
    const base = prev.$ref ? { description: e.label ?? "תשובה" } : prev;
    op.responses[e.status] = { ...base, content: { "application/json": { examples: { ...(base.content?.["application/json"]?.examples ?? {}), [e.label ?? "דוגמה"]: { summary: e.label ?? "דוגמה", value: e.response } } } } };
    if (e.request && !op.requestBody) op.requestBody = { content: { "application/json": { example: e.request } } };
  }
}
const out = path.join(root, "docs/openapi.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(doc, null, 1) + "\n");
const count = Object.values(paths).reduce((s, v) => s + Object.keys(v).length, 0);
console.log(`נכתבו ${count} נתיבים (${Object.keys(paths).length} כתובות) אל ${path.relative(root, out)}`);
process.exit(0);
