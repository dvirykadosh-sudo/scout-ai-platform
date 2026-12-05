# מפת קוד: איפה כל דבר, ואיך מוסיפים

אפיון ארכיטקטורה כללי: [`ARCHITECTURE.md`](ARCHITECTURE.md). כללי תרומה: [`CONTRIBUTING.md`](CONTRIBUTING.md).

## מבנה

| תיקייה | מה בה |
|---|---|
| `backend/src/` | שרת Express 5. קבצי `routes-*.js` מגדירים נתיבים, קבצי `*-core.js` ו-`*-db.js` מכילים לוגיקה ושאילתות, `*-schema.js` מגדירים טבלאות. `app.js` מחבר הכול, `all.js` מרים שרת ואתר יחד |
| `backend/test/` | בדיקות `node:test`. `helpers/cal76-env.js` מרים שרת עם מסד בזיכרון |
| `frontend/src/app/` | עמודי Next.js (App Router). `(site)` הוא האתר עם התפריט |
| `frontend/src/components/` | רכיבי ממשק. תיקיות `s85`, `s97` וכו' לפי השלב שבו נוספו |
| `frontend/src/lib/` | לוגיקה בצד הלקוח, `api.ts` (קריאות לשרת), `seo.ts`, `nav-config` ב-`components/shell/` |
| `e2e/` | סבבי דפדפן. `run-fresh.sh` מרים שרת נקי ומריץ סבב |
| `tools/` | סריקת סודות, איכות, עומס, יצירת מסמכים, אריזה |
| `docs/` | המסמכים. `openapi.json` ו-`ENV.md` ו-`DATA-MODEL.md` נוצרים אוטומטית, לא עורכים ידנית |

## להוסיף נתיב API

1. בקובץ `routes-*.js` מתאים (או חדש עם `registerXRoutes(app, deps)` שמחברים ב-`app.js`): `app.get("/api/...", limiter(...), requireUser, handler)`.
2. אימות קלט עם zod. כל נתיב כתיבה חייב להחזיר 400 על קלט פגום, לא 500.
3. בדיקת הרשאה: מי רשאי, ומה מקבל מי שלא (404 להסתרת קיום, 403 לתפקיד נמוך).
4. טבלה חדשה: `CREATE TABLE IF NOT EXISTS` בקובץ ה-schema. **לא מעלים את `SCHEMA_VERSION`** אלא אם משנים טבלה קיימת.
5. נתונים אישיים חדשים: להוסיף שורה ל-`DATA_MAP` ב-`backend/src/p92.js` (בדיקה נכשלת אם חסר), ולהריץ `node tools/docs/data-model.mjs`.
6. בדיקה ב-`backend/test/stageNN.test.js`: הצלחה, 401, הרשאה, קלט פגום.
7. `node backend/scripts/gen-openapi.mjs`. אם נוסף משתנה סביבה: להוסיף תיאור ל-`tools/docs/env-notes.json` ולהריץ `node tools/docs/env-table.mjs`.

## להוסיף עמוד

1. `frontend/src/app/(site)/<שם>/page.tsx` עם `metadata`, ורכיב ב-`components/`.
2. פריט תפריט ב-`components/shell/nav-config.ts`.
3. עמוד פרטי (דורש כניסה): להוסיף ל-`PRIVATE_PATHS` ב-`lib/seo.ts`, כדי שלא ייסרק ולא ייכנס ל-sitemap.
4. מחלקות: `btn ghost` (לא `btn-ghost`), `btn-small`, `btn-primary`. סריקת הממשק בבדיקות נכשלת על מחלקה שלא קיימת.
5. בדיקות: `npx tsc --noEmit -p . --noUnusedLocals`, `npm run lint:client`, `node run.mjs build-prod`, וסבב e2e שמכסה את העמוד (axe, בלי גלילה אופקית ב-390px). אם בעמוד יש מה שנפתח בלחיצה (חלון, תפריט, לשונית) או טופס עם שגיאות: גם סריקת המצבים האינטראקטיביים (`e2e/e2e-round-bq.mjs`, עם `SWEEP_ONLY` לעמוד שלכם). בטופס: שדה לא תקין מסומן `aria-invalid` עם הודעה מקושרת והמיקוד עובר אליו (`error` של `Field`, או `useFieldFlags` ב-`components/ui.tsx` כשההודעה אחת מעל הטופס). כפתור שליחה שנחסם בזמן בקשה מקבל את המיקוד בחזרה לבד (`lib/focus148.ts`), ושגיאת אימות מהשרת מציגה את מה שצריך לתקן (`errorMessage` ב-`lib/api.ts`).

## להוסיף בדיקה

קובץ `backend/test/*.test.js`, `startEnv()` מחזיר `{ db, base, call, reg, adminTok, close }`. `reg("שם")` יוצר משתמש עם טוקן, `call(method, path, token, body)` קורא ל-API. תמיד `await env.close()` ב-`finally`. מגבלות הקצב כבויות ב-`NODE_ENV=test`; בדיקת 429 אמיתית דורשת שרת פרודקשן נפרד (ראו `stage99.test.js`).

## ביצועים

שאילתה כבדה וחוזרת: `memo` עם `dataVersion` מ-`perf88-core.js` (ביטול מדויק לפי טבלאות). עבודה כבדה (ייצוא): `heavyJobs`. קריאה ל-AI: דרך `ai-router.js`, שמגביל מקביליות.
