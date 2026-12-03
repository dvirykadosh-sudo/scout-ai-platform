"use client";

import { plainHe, toastMs } from "@/lib/a86";
import { autoIsLight } from "@/lib/s87";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { API_URL, csrfToken, storageGet, storageSet } from "@/lib/api";

/* ───────────── accessibility settings ───────────── */
interface A11yCtx {
  highContrast: boolean;
  largeText: boolean;
  toggleContrast: () => void;
  toggleLarge: () => void;
  theme: "auto" | "dark" | "light";
  cycleTheme: () => void;
}
const A11y = createContext<A11yCtx | null>(null);
export const useA11y = () => {
  const c = useContext(A11y);
  if (!c) throw new Error("A11y provider missing");
  return c;
};

/* ───────────── admin session ───────────── */
export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: "ADMIN" | "INSTRUCTOR";
  mustChangePw: boolean;
  staffRole?: "SUPER" | "CONTENT" | "USERS" | "VIEWER" | null;
  email?: string;
  phone?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  totpEnabled?: boolean;
  termsAccepted?: boolean;
}
export const isAdminUser = (u: SessionUser | null | undefined): boolean => !!u && u.role === "ADMIN" && !u.mustChangePw;
interface AuthCtx {
  token: string | null;
  user: SessionUser | null;
  ready: boolean;
  setSession: (token: string, user: SessionUser) => void;
  clear: () => void;
}
const Auth = createContext<AuthCtx | null>(null);
export const useAuth = () => {
  const c = useContext(Auth);
  if (!c) throw new Error("Auth provider missing");
  return c;
};

/* ───────────── toasts ───────────── */
export interface ToastOptions {
  kind?: "info" | "success" | "error";
  action?: { label: string; onClick: () => void };
  /** שלב 87: משך קבוע (למשל חלון "ביטול" שתואם לזמן שבו הפעולה עדיין הפיכה) */
  ms?: number;
}
interface ToastItem extends ToastOptions {
  id: number;
  message: string;
}
type ToastFn = (message: string, options?: ToastOptions) => void;
const Toast = createContext<ToastFn | null>(null);
export const useToast = () => {
  const c = useContext(Toast);
  if (!c) throw new Error("Toast provider missing");
  return c;
};

const SESSION_KEY = "scout.session";

export function Providers({ children }: { children: ReactNode }) {
  const [highContrast, setHc] = useState(false);
  const [largeText, setLarge] = useState(false);
  const [theme, setTheme] = useState<"auto" | "dark" | "light">("auto");
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  // restore settings (the inline script in layout already applied the classes before paint)
  useEffect(() => {
    setHc(document.documentElement.classList.contains("hc"));
    setLarge(document.documentElement.classList.contains("large"));
    const savedTheme = storageGet("scout.theme");
    if (savedTheme === "dark" || savedTheme === "light") setTheme(savedTheme);
    // admins stay signed in only for this browser tab; instructors stay signed in on their device
    const read = (store: () => Storage) => {
      try {
        const raw = store().getItem(SESSION_KEY);
        return raw ? (JSON.parse(raw) as { token: string; user: SessionUser }) : null;
      } catch {
        return null;
      }
    };
    const saved = read(() => window.sessionStorage) ?? read(() => window.localStorage);
    if (saved?.user?.role) {
      setToken(saved.token);
      setUser(saved.user);
    }
    setReady(true);
  }, []);

  const toggleContrast = useCallback(() => {
    setHc((v) => {
      document.documentElement.classList.toggle("hc", !v);
      storageSet("scout.hc", v ? "0" : "1");
      return !v;
    });
  }, []);
  const toggleLarge = useCallback(() => {
    setLarge((v) => {
      document.documentElement.classList.toggle("large", !v);
      storageSet("scout.large", v ? "0" : "1");
      return !v;
    });
  }, []);

  // theme: "auto" follows the device, and reacts when the device changes
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    // שלב 87: באוטומטי אפשר גם "לפי שעה" (נבדק שוב כל כמה דקות ובחזרה ללשונית)
    const apply = () => document.documentElement.classList.toggle("light", theme === "light" || (theme === "auto" && autoIsLight()));
    apply();
    if (theme !== "auto") return;
    mq.addEventListener("change", apply);
    window.addEventListener("scout:theme-hours", apply);
    document.addEventListener("visibilitychange", apply);
    const t = window.setInterval(apply, 5 * 60_000);
    return () => {
      mq.removeEventListener("change", apply);
      window.removeEventListener("scout:theme-hours", apply);
      document.removeEventListener("visibilitychange", apply);
      window.clearInterval(t);
    };
  }, [theme]);
  const cycleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "auto" ? "light" : t === "light" ? "dark" : "auto";
      storageSet("scout.theme", next);
      return next;
    });
  }, []);

  const setSession = useCallback((t: string, u: SessionUser) => {
    setToken(t);
    setUser(u);
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(SESSION_KEY);
      (u.role === "ADMIN" ? window.sessionStorage : window.localStorage).setItem(SESSION_KEY, JSON.stringify({ token: t, user: u }));
    } catch {
      /* ignore */
    }
  }, []);
  // שלב 91: במצב עוגייה, גם קריאות fetch ישירות (הורדות, העלאות) שולחות X-CSRF-Token לבקשות כתיבה לאותו אתר
  useEffect(() => {
    const orig = window.fetch;
    const patched: typeof fetch = (input, init) => {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const same = url.startsWith("/") || url.startsWith(window.location.origin) || (API_URL && url.startsWith(API_URL));
      const csrf = csrfToken();
      if (same && csrf && method !== "GET" && method !== "HEAD") {
        const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (!h.has("X-CSRF-Token")) h.set("X-CSRF-Token", csrf);
        return orig(input, { ...init, headers: h });
      }
      return orig(input, init);
    };
    window.fetch = patched;
    return () => {
      window.fetch = orig;
    };
  }, []);
  const clear = useCallback(() => {
    // מבטלים את החיבור גם בשרת, כדי שהאסימון לא יישאר בתוקף
    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY) ?? window.localStorage.getItem(SESSION_KEY);
      const t = raw ? (JSON.parse(raw) as { token?: string }).token : null;
      // שלב 91: במצב עוגייה גם האסימון וגם ה-CSRF נשלחים, ואחר כך העוגיות נמחקות
      const csrf = csrfToken();
      if (t) void fetch(`${API_URL}/api/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${t}`, ...(csrf ? { "X-CSRF-Token": csrf } : {}) } })
        .catch(() => {})
        .finally(() => csrf && void fetch(`${API_URL}/api/auth/logout-cookies`, { method: "POST", headers: { "X-CSRF-Token": csrf } }).catch(() => {}));
    } catch {
      /* ignore */
    }
    setToken(null);
    setUser(null);
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    // שלב 64: מנקים את מטמון ה-Service Worker, כדי שלא יישאר בדפדפן תוכן של מי שהתנתק
    try {
      navigator.serviceWorker?.controller?.postMessage("clear-private");
    } catch {
      /* ignore */
    }
  }, []);

  const toast = useCallback<ToastFn>((message, options = {}) => {
    const id = nextId.current++;
    // אותה הודעה לא מוצגת פעמיים במקביל (למשל כמה רכיבים שמגלים יחד שההתחברות פגה)
    // שלב 86: עברית פשוטה (אם נבחרה), ומשך לפי אורך ההודעה (או עד שסוגרים). ההודעה עצמה היא status/alert, ולכן מוכרזת
    const text = plainHe(message);
    setToasts((t) => (t.some((x) => x.message === text) ? t : [...t, { id, message: text, ...options }]));
    const ms = options.ms ?? toastMs(text, !!options.action);
    if (ms !== null) window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
  }, []);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  useEffect(() => {
    const h = () => {
      clear();
      toast("ההתחברות פגה. התחברו שוב.", { kind: "error" });
    };
    window.addEventListener("scout:session-expired", h);
    return () => window.removeEventListener("scout:session-expired", h);
  }, [clear, toast]);

  const a11y = useMemo(() => ({ highContrast, largeText, toggleContrast, toggleLarge, theme, cycleTheme }), [highContrast, largeText, toggleContrast, toggleLarge, theme, cycleTheme]);
  const auth = useMemo(() => ({ token, user, ready, setSession, clear }), [token, user, ready, setSession, clear]);

  return (
    <A11y.Provider value={a11y}>
      <Auth.Provider value={auth}>
        <Toast.Provider value={toast}>
          {children}
          <div className="toast-region" role="region" aria-label="הודעות מערכת">
            {toasts.map((t) => (
              <div key={t.id} className={`toast toast-${t.kind ?? "info"}`} role={t.kind === "error" ? "alert" : "status"}>
                <span>{t.message}</span>
                {t.action && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      t.action?.onClick();
                      dismiss(t.id);
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
                <button type="button" className="icon-btn" aria-label="סגירת ההודעה" onClick={() => dismiss(t.id)}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </Toast.Provider>
      </Auth.Provider>
    </A11y.Provider>
  );
}

export { storageGet };
