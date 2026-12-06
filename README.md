# מחולל פעולות · שבט מעוז, ראשון לציון

אתר בעברית (RTL) שעוזר למדריכי צופים להכין פעולה בדקות: מחולל פעולות, מאגר משותף, ספריית מתודות, עורך כתיבה, עוזר אישי, יומן ותכנון, חידונים ומשחקים, עבודת צוות, וייצוא ל-Word, PDF ווואטסאפ. לוח בקרה למנהל, ללא תלות ב-AI חיצוני (יש מחולל מקומי). **100 שלבי בנייה**, ראו [`docs/STAGES.md`](docs/STAGES.md).

| | |
|---|---|
| חזית | Next.js 16, React, TypeScript, עברית ו-RTL, PWA |
| שרת | Express 5 על Node 22.13 ומעלה, `node:sqlite` (בלי שרת מסד נפרד) |
| פריסה | Render, תוכנית חינמית מספיקה, פריסה אוטומטית מ-GitHub |
| שמירת נתונים | גיבוי מוצפן למאגר פרטי ב-GitHub (כי הדיסק בתוכנית חינמית זמני) |

## מריצים (דקה וחצי עד שהאתר למעלה)

```
npm run setup      # התקנה ובנייה, פעם אחת (Windows: לחיצה כפולה על install.bat)
npm start          # האתר http://localhost:3000, השרת http://localhost:4000 (Windows: start.bat)
```

כניסה ראשונה: משתמש `admin`. בפיתוח הסיסמה `admin123` והאתר ידרוש להחליף אותה. **בפרודקשן** השרת לא יעלה בלי `ADMIN_PASSWORD` חזקה. דרישות: Node.js 22.13 ומעלה.

## בודקים

```
npm run verify            # הכול לפני שליחה: lint, tsc, סודות, openapi, בדיקות שרת, build
npm test                  # רק בדיקות השרת (כ-2,000 בדיקות, דקה)
cd e2e && sh run-fresh.sh e2e-round-bp.mjs    # סבב דפדפן על שרת נקי (ראו e2e/ROUNDS.md)
```

## מפרסמים

1. `git push` ל-GitHub. Render בונה ומפרסם לבד (`render.yaml`).
2. לפני הפרסום עוברים על [`docs/RELEASE-CHECKLIST.md`](docs/RELEASE-CHECKLIST.md) (עמוד אחד).
3. אחרי הפרסום: `/api/health` מציג את הגרסה (`build`), ולוח הבקרה ← "תפעול ואמינות" צריך להיות ירוק.
4. משהו נשבר: Render ← Deploys ← Rollback ([`docs/OPERATIONS.md`](docs/OPERATIONS.md)).

## איפה מוצאים

| רוצים | קובץ |
|---|---|
| **להשתמש באתר** (מדריך צופים) | [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) |
| **לנהל**: משתמשים, הזמנות, גיבוי, תחזוקה | [`docs/ADMIN-GUIDE.md`](docs/ADMIN-GUIDE.md) |
| **להפעיל**: Render, פרסום, שחזור, האתר נפל | [`docs/OPERATIONS.md`](docs/OPERATIONS.md), [`docs/RUNBOOK.md`](docs/RUNBOOK.md) |
| **חירום**: סוד נחשף או אירוע אבטחה | [`docs/EMERGENCY.md`](docs/EMERGENCY.md), [`docs/INCIDENT.md`](docs/INCIDENT.md) |
| משתני סביבה (שם, תפקיד, ברירת מחדל, סודי) | [`docs/ENV.md`](docs/ENV.md) |
| **להמשיך לפתח**: מפת קוד, ארכיטקטורה, כללים | [`docs/CODE-MAP.md`](docs/CODE-MAP.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) |
| מודל הנתונים (נוצר מהמסד) | [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) |
| למה בחרנו כך (ADR) | [`docs/adr/`](docs/adr/) |
| API | [`docs/openapi.json`](docs/openapi.json) |
| פרטיות: מה נשמר ולכמה זמן | [`docs/PRIVACY-GUIDE.md`](docs/PRIVACY-GUIDE.md), [`docs/PRIVACY-CHECKLIST.md`](docs/PRIVACY-CHECKLIST.md) |
| אבטחה וביצועים | [`docs/PENTEST-98.md`](docs/PENTEST-98.md), [`docs/PERF-99.md`](docs/PERF-99.md) |
| גיבוי: האם אפשר באמת לשחזר? (תרגיל שחזור שבועי) | [`docs/RESTORE-DRILL.md`](docs/RESTORE-DRILL.md) |
| לפני ואחרי כל 100 השלבים | [`docs/BEFORE-AFTER.md`](docs/BEFORE-AFTER.md) |
| חוב טכני ומפת דרכים | [`docs/TECH-DEBT.md`](docs/TECH-DEBT.md), [`docs/ROADMAP-NEXT.md`](docs/ROADMAP-NEXT.md) |
| יומן הבנייה המלא | [`docs/STAGES.md`](docs/STAGES.md), [`docs/STAGES-LOG.md`](docs/STAGES-LOG.md) |
| דומיין, VPS, מיילים, נגישות | [`deploy/`](deploy/), [`SMTP-SETUP.md`](SMTP-SETUP.md), [`NVDA-CHECKLIST.md`](NVDA-CHECKLIST.md) |

## מגבלות שחשוב לדעת

- בתוכנית החינמית של Render האתר נרדם אחרי כ-15 דקות בלי תנועה, והכניסה הראשונה אחריו לוקחת עד דקה.
- `COOKIE_AUTH` (אסימון בעוגיית HttpOnly) ו-`CSP_NONCE` כבויים כברירת מחדל בקוד ודורשים הפעלה ידנית בכל סביבה חדשה. באתר החי שניהם פעילים (נבדק ב-5.12.2026).
- התיעוד נכתב לפי הקוד. לא נבדק פרסום אמיתי ב-Render מול משתמש חדש, ולא בוצעה בדיקת חדירה חיצונית.
