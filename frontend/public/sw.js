/* Service worker: lets saved activities and the field mode work without a signal. */
// שלב 64: לא שומרים בקשות עם Authorization או תשובות private/no-store, והמטמון מוגבל בגודל.
// שלב 85 (v4): עמודי "במכשיר" ו"מצב שטח" נשמרים מראש עם הקבצים שלהם, נכסים עם גרסה (hash בשם) נשמרים לתמיד,
// עמוד שלא נשמר נופל לעמוד "במכשיר" כשאין רשת, וגרסה חדשה מחכה להסכמה ("יש גרסה חדשה") במקום להחליף קוד באמצע פעולה.
// Push: התראה בלי תוכן; ה-service worker שואל את השרת מה להציג לפי כתובת המנוי.
const VERSION = "v5";
const MAX_ENTRIES = 60;
const MAX_STATIC = 250;
const STATIC = `static-${VERSION}`;
const PAGES = `pages-${VERSION}`;
const SHELL = `shell-${VERSION}`;
const OK_API = [/^\/api\/activities\/\d+$/, /^\/api\/meta$/];
const PRECACHE = ["/field", "/device", "/manifest.webmanifest", "/icon-192.v2.png", "/icon-512.v2.png", "/logo-maoz-320.v2.webp"];
const VERSIONED = /^\/(_next\/static\/|shots\/|icon-|apple-touch-icon|logo-maoz-.*\.v\d+\.)/;

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      for (const u of PRECACHE) {
        try {
          const res = await fetch(u, { cache: "no-cache" });
          if (!res.ok) continue;
          await cache.put(u, res.clone());
          if ((res.headers.get("content-type") || "").includes("text/html")) {
            // הקבצים שהעמוד צריך (JS ו-CSS עם גרסה בשם), כדי שייפתח גם בלי קליטה
            const html = await res.text();
            const assets = [...new Set([...html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)].map((m) => m[0]))];
            const st = await caches.open(STATIC);
            await Promise.all(assets.map((a) => fetch(a).then((r) => r.ok && st.put(a, r)).catch(() => {})));
          }
        } catch {
          /* בלי רשת בהתקנה: ננסה בפעם הבאה */
        }
      }
      // התקנה ראשונה (אין עדיין גרסה פעילה): נכנסים מיד. עדכון: מחכים להסכמה מהעמוד
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});
self.addEventListener("message", (e) => {
  // התנתקות: מוחקים את מטמון הדפים והתשובות
  if (e.data === "clear-private") e.waitUntil(caches.delete(PAGES));
  if (e.data === "skip-waiting") self.skipWaiting();
  // "מחיקת המטמון המקומי": הכול, כולל הנכסים
  if (e.data === "clear-all") e.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC, PAGES, SHELL].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const shareable = (req, res) => {
  if (!res || !res.ok || res.status !== 200) return false;
  if (req.headers.has("authorization")) return false;
  return !/no-store|private/i.test(res.headers.get("cache-control") || "");
};

async function trim(cache, max = MAX_ENTRIES) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function networkFirst(req, cacheName, isPage) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (shareable(req, res)) cache.put(req, res.clone()).then(() => trim(cache)).catch(() => {});
    return res;
  } catch (err) {
    const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    if (isPage) {
      // עמוד שלא נשמר: עמוד "במכשיר", שמציג את מה ששמור (ופותח את הפעולה המבוקשת אם היא שמורה)
      const shell = await caches.match("/device");
      if (shell) return shell;
    }
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = (await cache.match(req)) || (await caches.match(req));
  if (hit) return hit;
  const res = await fetch(req);
  if (shareable(req, res)) cache.put(req, res.clone()).then(() => trim(cache, MAX_STATIC)).catch(() => {});
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const p = url.pathname;
  // וידאו וכתוביות: לא עוברים דרך ה-service worker (בקשות טווח ו-206 לא נשמרות במטמון)
  if (req.headers.has("range") || /\.(mp4|vtt|webm|mp3)$/i.test(p)) return;
  if (p.startsWith("/api/")) {
    // בקשה עם הרשאה (משתמש מחובר) עוברת ישר לרשת ולא נשמרת ולא מוגשת ממטמון (המכשיר שומר אותה ב-IndexedDB)
    if (!req.headers.has("authorization") && OK_API.some((r) => r.test(p))) e.respondWith(networkFirst(req, PAGES, false));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (VERSIONED.test(p)) return void e.respondWith(cacheFirst(req));
  if (p.startsWith("/_next/")) return;
  e.respondWith(networkFirst(req, PAGES, req.mode === "navigate"));
});

// ───── Push (שלב 85) ─────
self.addEventListener("push", (e) => {
  e.waitUntil(
    (async () => {
      let msg = { title: "מחולל הפעולות", body: "יש עדכון ביומן שלך.", url: "/calendar" };
      try {
        const sub = await self.registration.pushManager.getSubscription();
        if (sub) {
          const r = await fetch("/api/s85/push/latest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
          if (r.ok) msg = await r.json();
        }
      } catch {
        /* בלי רשת: ההודעה הכללית */
      }
      await self.registration.showNotification(msg.title, { body: msg.body, icon: "/icon-192.v2.png", badge: "/icon-192.v2.png", lang: "he", dir: "rtl", tag: "maoz-reminder", data: { url: msg.url || "/calendar" } });
    })(),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/calendar";
  const safe = /^\/(?!\/)/.test(url) ? url : "/calendar";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.navigate(safe).then((w) => w && w.focus());
      return self.clients.openWindow(safe);
    }),
  );
});
