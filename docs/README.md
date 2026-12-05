# אינדקס התיעוד

התיעוד נמצא בשורש המאגר ובתיקיית `deploy/`. הטבלה הזו מרכזת אותו לפי מטרה.

| רוצים | קובץ |
|---|---|
| להבין מה האתר עושה ואיך מתקינים | [`README.md`](../README.md); יומן השלבים: [`STAGES.md`](STAGES.md) |
| לפרוס ל-Render, בחינם או בתשלום | [`DEPLOY.md`](../DEPLOY.md), [`deploy/FREE.md`](../deploy/FREE.md) |
| דומיין משלכם | [`deploy/DOMAIN.md`](../deploy/DOMAIN.md) |
| שרת וירטואלי (VPS) | [`deploy/VPS.md`](../deploy/VPS.md) |
| להגדיר שליחת מיילים | [`SMTP-SETUP.md`](../SMTP-SETUP.md) |
| אבטחה: ממצאים ותיקונים | [`SECURITY-AUDIT.md`](../SECURITY-AUDIT.md) |
| בדיקת נגישות עם קורא מסך | [`NVDA-CHECKLIST.md`](../NVDA-CHECKLIST.md) |
| בדיקת נגישות אוטומטית של מה שנפתח בלחיצה ושל טפסים (חלונות, תפריטים, שגיאות, מקלדת) | [`e2e/README.md`](../e2e/README.md), סריקת המצבים האינטראקטיביים |
| פיילוט עם שבט | [`PILOT-KIT.md`](../PILOT-KIT.md) |
| מפרט הבנייה המקורי | [`BUILD_SPEC.md`](../BUILD_SPEC.md) |
| לדעת אם אפשר לשחזר מהגיבוי (תרגיל שחזור שבועי, כרטיס מצב הנתונים) | [`RESTORE-DRILL.md`](RESTORE-DRILL.md) |
| רשימת הנתיבים של ה-API | [`openapi.json`](openapi.json) |
| בדיקת קוד (ESLint) | [`tools/lint/README.md`](../tools/lint/README.md) |

## מפת ה-API

`docs/openapi.json` נוצר אוטומטית מהנתיבים שרשומים בשרת: `npm run docs:api`. הוא מציג נתיבים, שיטות ופרמטרים בכתובת. שדות הגוף מתוארים בסכמות ב-`backend/src/validate.js` ובקבצי `routes-*.js`. אפשר לפתוח אותו ב-Swagger Editor (editor.swagger.io).

## משתני סביבה

הרשימה המלאה עם הסברים: [`backend/.env.example`](../backend/.env.example).

## בדיקות

```
npm test                 # בדיקות השרת (node:test)
npm run typecheck        # TypeScript באתר
npm run lint:setup && npm run lint   # ESLint לשרת
```

## מסמכים של שלב 100

[`USER-GUIDE.md`](USER-GUIDE.md) · [`ADMIN-GUIDE.md`](ADMIN-GUIDE.md) · [`OPERATIONS.md`](OPERATIONS.md) · [`EMERGENCY.md`](EMERGENCY.md) · [`RELEASE-CHECKLIST.md`](RELEASE-CHECKLIST.md) · [`ENV.md`](ENV.md) · [`DATA-MODEL.md`](DATA-MODEL.md) · [`CODE-MAP.md`](CODE-MAP.md) · [`adr/`](adr/) · [`TECH-DEBT.md`](TECH-DEBT.md) · [`ROADMAP-NEXT.md`](ROADMAP-NEXT.md) · [`BEFORE-AFTER.md`](BEFORE-AFTER.md) · [`PRIVACY-GUIDE.md`](PRIVACY-GUIDE.md) · [`STAGES.md`](STAGES.md)
