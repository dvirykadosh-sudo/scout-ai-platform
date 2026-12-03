# ארכיטקטורה (למי שממשיך את הפיתוח)

```mermaid
flowchart LR
  B[דפדפן / PWA] -->|HTTPS| S[Express: backend/src/all.js]
  S -->|/api/*| R[routes-*.js]
  S -->|שאר הנתיבים| N[Next.js: frontend, בנוי מראש]
  R --> L[מודולי לוגיקה: ops93, p92, sec91, learn96...]
  R --> D[(SQLite: node:sqlite)]
  L --> D
  D -->|גיבוי מוצפן| G[(מאגר GitHub פרטי)]
  N -->|SSR: קריאה פנימית| R
```

## שכבות
- `backend/src/all.js` מרים את השרת, מחבר גיבוי ושמירה, וסוגר בצורה מסודרת. `app.js` מרכיב את Express: middleware, ואז `register*Routes` לכל שלב.
- `routes-*.js` רק מאמתים קלט, בודקים הרשאה וקוראים ללוגיקה. הלוגיקה והנתונים ב-`*.js` שאינם routes. שערי האיכות (`tools/quality`) אוכפים שלוגיקה לא מייבאת נתיבים.
- `db.js`: סכמה (`SCHEMA_VERSION`) ומיגרציות. טבלאות של שלבים חדשים נוצרות ב-`CREATE TABLE IF NOT EXISTS` במודול עצמו.
- `frontend/src`: `app/` עמודים, `components/` רכיבים לפי שלב, `lib/` עזרים ללא רכיבים, `styles/` CSS לפי שלב.

## נקודות שחשוב להכיר
- **סדר middleware**: כל מה שקורא את המשתמש (`optionalAuth`) חייב לבוא אחרי `req.db`, אחרת חיבור שבוטל נשאר תקף.
- **דגלים** (כבויים כברירת מחדל): `COOKIE_AUTH`, `CSP_NONCE`, `LOG_JSON`, `ALLOW_INDEXING=0`.
- **אחסון**: Render בתוכנית חינמית אינו שומר דיסק. המסד מגובה ל-GitHub (`DATA_REPO`, `DATA_TOKEN`, `BACKUP_KEY`), ועולה משם.
- **audit_log** הוא append-only. לא מעדכנים אותו.
- **בדיקות**: `npm run verify` לפני שליחה. סבבי דפדפן: `e2e/ROUNDS.md`.
- נתיב ציבורי חדש נרשם ב-`PUBLIC` ב-`backend/test/security-probe.test.js`, ובדיקות חדשות עוברות את שערי האיכות.
- מסמכים: `docs/RUNBOOK.md` (תפעול), `docs/SEO.md`, `docs/INCIDENT.md`, `docs/PRIVACY-CHECKLIST.md`, `docs/CONTRIBUTING.md`.
