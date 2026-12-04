import { z } from "zod";
import { AGE_GROUPS, METHOD_NAMES, ROLES, STAGE_NAMES } from "./shared/constants.js";
import { ACCESS_IDS } from "./access-tags.js";
import { styleSchema } from "./style.js";
import { KIND_IDS } from "./kinds.js";

const text = (max) => z.string().trim().max(max);

export const generateSchema = z
  .object({
    topic: text(120).min(2, "יש להזין נושא לפעולה"),
    value: text(120).default(""),
    ageGroup: z.enum(AGE_GROUPS, { error: "יש לבחור שכבת גיל מהרשימה" }),
    participants: z.coerce.number().int().min(1, "לפחות משתתף אחד").max(200, "עד 200 משתתפים").default(20),
    tribe: text(60).default("שבט מעוז"),
    battalion: text(60).default(""),
    instructor: text(60).min(1, "יש להזין שם מדריך/ה"),
    role: z.enum(ROLES).default("מדריך"),
    methods: z
      .array(
        z.object({
          name: z.enum(METHOD_NAMES, { error: "שיטה לא מוכרת" }),
          minutes: z.coerce.number().int().min(1, "לפחות דקה").max(120, "עד 120 דקות לשיטה"),
        }),
      )
      .min(1, "יש לבחור לפחות שיטה אחת")
      .max(12),
    activeScouting: z.boolean().default(false),
    energeticMode: z.boolean().default(false),
    kind: z.enum(KIND_IDS).optional(),
    style: styleSchema,
  })
  .superRefine((v, ctx) => {
    const names = v.methods.map((m) => m.name);
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: "custom", path: ["methods"], message: "שיטה מופיעה פעמיים" });
    }
    const total = v.methods.reduce((s, m) => s + m.minutes, 0);
    if (total < 5 || total > 180) {
      ctx.addIssue({ code: "custom", path: ["methods"], message: "זמן הפעולה הכולל חייב להיות בין 5 ל-180 דקות" });
    }
  });

export const stageSchema = z.object({
  name: z.enum(STAGE_NAMES),
  minutes: z.coerce.number().int().min(1, "לפחות דקה לכל שלב").max(180),
  layer: text(80).min(1),
  content: text(3000).min(5, "תוכן השלב קצר מדי"),
});

export const stagesSchema = z.array(stageSchema).length(5, "חייבים להיות בדיוק 5 שלבים").superRefine((st, ctx) => {
  st.forEach((s, i) => {
    if (s.name !== STAGE_NAMES[i]) {
      ctx.addIssue({ code: "custom", path: [i, "name"], message: `שלב ${i + 1} חייב להיות "${STAGE_NAMES[i]}"` });
    }
  });
});

export const updateSchema = z
  .object({
    title: text(120).min(2),
    author: text(80).nullable(),
    instructor: text(80).nullable(),
    instructorRole: z.enum(ROLES).nullable(),
    tribe: text(60).min(1),
    battalion: text(60).nullable(),
    ageGroup: z.enum(AGE_GROUPS),
    groupSize: z.coerce.number().int().min(1).max(200),
    leadingValue: text(160).min(1),
    equipment: text(500).min(1),
    safetyNotes: text(1000).min(1),
    conclusionNote: text(1000).nullable(),
    tags: z.array(text(40)).max(20),
    stages: stagesSchema,
  })
  .partial();

export const loginSchema = z.object({ username: text(60).min(1), password: z.string().min(1).max(200) });
export const changePwSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8, "הסיסמה חייבת להכיל לפחות 8 תווים").max(200),
});

export const listQuerySchema = z.object({
  q: text(100).optional(),
  fields: z.enum(["summary"]).optional(), // שלב 88: רשימה קלה, בלי טקסט השלבים
  age: z.enum(AGE_GROUPS).optional(),
  value: text(100).optional(),
  method: z.enum(METHOD_NAMES).optional(),
  tag: text(40).optional(),
  kind: z.enum(KIND_IDS).optional(),
  ids: z.string().regex(/^\d{1,9}(,\d{1,9}){0,99}$/, "רשימת מזהים לא תקינה").optional(),
  minDuration: z.coerce.number().int().min(1).max(300).optional(),
  maxDuration: z.coerce.number().int().min(1).max(300).optional(),
  energetic: z.enum(["1"]).optional(),
  scouting: z.enum(["1"]).optional(),
  lightGear: z.enum(["1"]).optional(),
  access: z.string().regex(new RegExp(`^(${ACCESS_IDS.join("|")})(,(${ACCESS_IDS.join("|")})){0,2}$`), "תגית נגישות לא מוכרת").optional(),
  author: text(60).optional(),
  minSize: z.coerce.number().int().min(1).max(200).optional(),
  maxSize: z.coerce.number().int().min(1).max(200).optional(),
  sort: z.enum(["new", "duration", "title", "rating", "popular", "relevance", "field"]).optional(),
  field: z.enum(["1"]).optional(), // שלב 145: רק פעולות שנבדקו בשטח
  wide: z.enum(["1"]).optional(), // שלב 143: גם התאמות חלשות בתוכן הפעולות (אחרת מוצגות רק ההתאמות הטובות)
  minRating: z.coerce.number().int().min(1).max(5).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
});

export const duplicateSchema = z.object({
  ageGroup: z.enum(AGE_GROUPS).optional(),
  durationMin: z.coerce.number().int().min(5).max(180).optional(),
  title: text(120).optional(),
});

export const ratingSchema = z.object({
  stars: z.coerce.number().int().min(1, "יש לבחור דירוג בין 1 ל-5").max(5, "יש לבחור דירוג בין 1 ל-5"),
  comment: text(600).optional().default(""),
  author: text(60).optional().default(""),
  ageUsed: z.enum(AGE_GROUPS).optional(),
});

export const importSchema = z.object({
  input: generateSchema,
  text: z.string().trim().min(40, "הדביקו את התשובה המלאה של ה-AI").max(20000),
});

export const registerSchema = z.object({
  username: text(30)
    .min(3, "שם משתמש: לפחות 3 תווים")
    .regex(/^[A-Za-z0-9_.\u0590-\u05FF-]+$/, "שם משתמש יכול להכיל אותיות, ספרות, נקודה, מקף וקו תחתון"),
  password: z.string().min(8, "הסיסמה חייבת להכיל לפחות 8 תווים").max(200),
  displayName: text(60).min(2, "יש להזין שם להצגה"),
  signupCode: text(100).optional().default(""),
});

export const adminUserPatchSchema = z.object({
  disabled: z.boolean().optional(),
  role: z.enum(["ADMIN", "INSTRUCTOR"]).optional(),
  resetPassword: z.boolean().optional(),
});

export const runSchema = z.object({
  ranOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "יש לבחור תאריך"),
  groupLabel: text(60).optional().default(""),
  worked: text(600).optional().default(""),
  changeNext: text(600).optional().default(""),
  notes: text(1000).optional().default(""),
  engagement: z.coerce.number().int().min(1).max(3).optional(),
  timing: z.enum(["short", "ok", "long"]).optional(),
});

export const bookletSchema = z.object({
  ids: z.array(z.coerce.number().int().min(1)).min(1, "בחרו לפחות פעולה אחת").max(40, "עד 40 פעולות בחוברת"),
  title: text(100).optional().default(""),
});

export const planSchema = z.object({
  weeks: z.coerce.number().int().min(1, "לפחות שבוע אחד").max(52, "עד 52 שבועות"),
  ageGroup: z.enum(AGE_GROUPS).optional(),
  values: z.array(text(120)).max(12).default([]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const multiPlanSchema = z.object({
  weeks: z.coerce.number().int().min(1, "לפחות שבוע אחד").max(52, "עד 52 שבועות"),
  ageGroups: z.array(z.enum(AGE_GROUPS)).min(1, "יש לבחור לפחות שכבה אחת").max(8, "עד 8 שכבות"),
  values: z.array(text(120)).max(12).default([]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const qualitySchema = z.object({
  items: z.array(z.object({ label: text(60), text: z.string().max(4000) })).min(1).max(20),
});

export const regenSchema = z.object({ variant: z.coerce.number().int().min(0).max(50).default(1), style: styleSchema.optional() });

export const emergencySchema = z.object({
  topic: text(120).default("פעולת חירום"),
  value: text(120).default(""),
  ageGroup: z.enum(AGE_GROUPS, { error: "יש לבחור שכבת גיל מהרשימה" }),
  tribe: text(60).default("שבט מעוז"),
  instructor: text(60).min(1, "יש להזין שם מדריך/ה"),
  role: z.enum(ROLES).default("מדריך"),
  participants: z.coerce.number().int().min(1).max(200).default(20),
  style: styleSchema,
  seed: z.coerce.number().int().default(0),
});

export const importParsedSchema = z.object({
  title: text(120).min(2, "יש להזין שם לפעולה"),
  ageGroup: z.enum(AGE_GROUPS, { error: "יש לבחור שכבת גיל מהרשימה" }),
  leadingValue: text(160).default(""),
  equipment: text(500).default(""),
  safetyNotes: text(1000).default(""),
  instructor: text(60).min(1, "יש להזין שם מדריך/ה"),
  tribe: text(60).default("שבט מעוז"),
  stages: stagesSchema,
});
