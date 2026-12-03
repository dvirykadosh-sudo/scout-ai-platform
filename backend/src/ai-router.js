// שלב 68: נתב AI רב-שכבתי וחינמי. מנסה לפי סדר את הספקים שהוגדר להם מפתח ב-Environment:
//   GEMINI_API_KEY  (Google AI Studio, שכבה חינמית)    GROQ_API_KEY  (Llama 3.3 70B, שכבה חינמית)    ANTHROPIC_API_KEY (קיים, בתשלום)
// ואם אף ספק לא זמין, לא מוגבל או נכשל, הקוראים עוברים לגרסה המקומית שעובדת במאה אחוז בלי שום מפתח.
//
// עקרונות:
//  • מפתחות נשלחים רק בכותרות (לא בכתובת), ולא נרשמים בשום לוג. status() מחזיר שמות ומצבים בלבד.
//  • פרטיות: לפני כל שליחה החוצה מוסתרים מיילים, טלפונים ומספרי זהות. AI_EXTERNAL=0 סוגר את כל השליחה החוצה.
//  • שכבה חינמית של ספק יכולה להשתמש בתוכן ששולחים אליה לשיפור המוצר שלו. לכן קוראים לנתב רק עם שאלות כלליות ועם
//    טקסט שהמדריך כתב בעצמו, ולעולם לא עם שיחות חניכים (עוזר השיחות וסטודיו הסיפור נשארים כמו שהיו).
//  • מגבלות רכות לכל ספק (בקשות לדקה וליום) שנמוכות מהשכבה החינמית, ומנגנון הפסקה אחרי 429 או תקלה, כדי לא "להישרף".
//  • בדיקות: fetchImpl, now ו-limits ניתנים להחלפה.
import { noExternalAi } from "./p92.js";
import { requireAiBudget } from "./ai-budget.js";
import { takeAiQuotaFromContext } from "./t82-quota.js";
import { config } from "./config.js";
import { limitConcurrency } from "./perf88-core.js";
import { redactText } from "./privacy-scan.js";

export const PROVIDER_IDS = ["gemini", "groq", "anthropic"];

const DEFAULT_MODELS = {
  // רשימה מופרדת בפסיקים: אם הדגם הראשון לא קיים יותר (404), עוברים לבא אחריו. אפשר לדרוס ב-GEMINI_MODEL.
  gemini: "gemini-3.5-flash-lite,gemini-3.8-flash",
  groq: "llama-3.3-70b-versatile",
  anthropic: "claude-sonnet-5-5",
};
// מגבלות רכות (ברירת מחדל). השכבות החינמיות משתנות מעת לעת, ולכן אפשר לשנות ב-AI_LIMITS_JSON.
const DEFAULT_LIMITS = {
  gemini: { rpm: 8, rpd: 400 },
  groq: { rpm: 20, rpd: 700 },
  anthropic: { rpm: 40, rpd: Infinity }, // התקרה שלו היא AI_DAILY_CAP (ai-budget.js)
};

export class AiUnavailable extends Error {
  constructor(msg = "no AI provider available") {
    super(msg);
    this.name = "AiUnavailable";
    this.code = "NO_PROVIDER";
  }
}

/** מסתיר מיילים, טלפונים ומספרי זהות לפני שליחה לספק חיצוני. שלב 84: גם כתובות מגורים, שמות משתמש ברשתות וקישורים (סריקת הפרטיות של שלב 74) */
export const redact = (s) =>
  redactText(redactBasic(s));
const redactBasic = (s) =>
  String(s ?? "")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[מייל]")
    .replace(/(?:\+?972|0)[\s-]?(?:\d[\s-]?){8,9}/g, "[טלפון]")
    .replace(/(?<![\d-])\d{9}(?![\d-])/g, "[מספר]");

const splitModels = (m) =>
  String(m || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** @returns {{ready:()=>boolean, configured:()=>boolean, status:()=>any[], chat:(opts:any)=>Promise<{text:string,provider:string,model:string}>}} */
export function createAiRouter({ keys = {}, models = {}, order, fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now, limits = {}, external = true, retries = 1, backoffMs = 250, concurrency = Number(process.env.AI_CONCURRENCY || 6), queueMax = Number(process.env.AI_QUEUE || 30), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const ids = (order && order.length ? order : PROVIDER_IDS).filter((id) => PROVIDER_IDS.includes(id));
  const st = {};
  // keys / models / external נקראים בכל קריאה (ולא נשמרים), כדי ששינוי הגדרה בזמן ריצה ובבדיקות יתקבל מיד
  const isOn = () => (typeof external === "function" ? !!external() : !!external);
  for (const id of PROVIDER_IDS) {
    st[id] = {
      get key() {
        return String(keys[id] || "");
      },
      get models() {
        return splitModels(models[id] || DEFAULT_MODELS[id]);
      },
      lim: { ...DEFAULT_LIMITS[id], ...(limits[id] || {}) },
      stamps: [],
      day: "",
      used: 0,
      until: 0,
      why: "",
      failures: 0,
    };
  }
  const dayKey = () => new Date(now()).toISOString().slice(0, 10);

  const usableNow = (id) => {
    const p = st[id];
    if (!isOn() || !p.key) return "off";
    const t = now();
    if (p.until > t) return p.why || "cooling";
    if (p.day !== dayKey()) {
      p.day = dayKey();
      p.used = 0;
    }
    if (p.used >= p.lim.rpd) return "daily-limit";
    p.stamps = p.stamps.filter((x) => t - x < 60_000);
    if (p.stamps.length >= p.lim.rpm) return "rate-limit";
    return "ready";
  };

  const cool = (id, ms, why) => {
    st[id].until = now() + ms;
    st[id].why = why;
  };

  async function callGemini(p, model, { system, user, json, maxTokens, temperature, timeoutMs, image }) {
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": p.key, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [...(image ? [{ inline_data: { mime_type: image.mime, data: image.data } }] : []), { text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature, ...(json ? { responseMimeType: "application/json" } : {}) },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, read: async () => (await res.json())?.candidates?.[0]?.content?.parts?.map((x) => x?.text || "").join("") };
  }
  async function callGroq(p, model, { system, user, json, maxTokens, temperature, timeoutMs }) {
    const res = await fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${p.key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: maxTokens,
        temperature,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, read: async () => (await res.json())?.choices?.[0]?.message?.content };
  }
  async function callAnthropic(p, model, { system, user, maxTokens, timeoutMs }) {
    // אותו מבנה בקשה בדיוק כמו שהיה לפני שלב 68, כדי שכל מי שכבר תלוי בו ימשיך לעבוד
    const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": p.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, read: async () => (await res.json())?.content?.[0]?.text };
  }
  // שלב 109: קטע קצר מגוף שגיאה של הספק, ליומן בלבד (בלי מפתחות), כדי להבין למה Google דוחה
  async function errBody(res) {
    try {
      const raw = typeof res.text === "function" ? await res.text() : JSON.stringify(await res.json());
      const msg = (() => {
        try {
          return JSON.parse(raw)?.error?.message || raw;
        } catch {
          return raw;
        }
      })();
      return ` «${String(msg).replace(/\s+/g, " ").replace(/AIza[\w-]{10,}/g, "[key]").slice(0, 160)}»`;
    } catch {
      return "";
    }
  }
  const CALL = { gemini: callGemini, groq: callGroq, anthropic: callAnthropic };
  // שלב 107: כש-Gemini מחזיר 404 לכל הדגמים שהוגדרו (דגם שיצא משימוש), שואלים את Google אילו דגמים זמינים למפתח ובוחרים את החדש ביותר מסוג flash
  async function discoverGemini(p) {
    try {
      const res = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": p.key }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return [];
      const j = await res.json();
      const names = (j?.models || [])
        .filter((m) => (m?.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m?.name || "").replace(/^models\//, ""));
      const ver = (n) => parseFloat(n.match(/^gemini-(\d+(?:\.\d+)?)/)?.[1] ?? "0");
      const flash = names.filter((n) => /^gemini-\d+(\.\d+)?-flash$/.test(n)).sort((a, b) => ver(b) - ver(a));
      const alias = names.includes("gemini-flash-latest") ? ["gemini-flash-latest"] : [];
      return [...flash.slice(0, 2), ...alias].slice(0, 3);
    } catch {
      return [];
    }
  }
  // שלב 99: תור הוגן (FIFO) לקריאות לספקי ה-AI. עד `concurrency` במקביל ועד `queueMax` ממתינות. מעבר לזה זורקים BUSY והקוראים חוזרים למחולל המקומי,
  // במקום שבערב פעולה מאות בקשות יפתחו מאות קריאות במקביל ויפילו את הזיכרון או יחסמו את המכסה של הספק
  const gate = limitConcurrency(concurrency, queueMax);
  async function callWithRetry(id, p, model, opt) {
    return gate(() => callWithRetryRaw(id, p, model, opt));
  }
  async function callWithRetryRaw(id, p, model, opt) {
    for (let attempt = 0; ; attempt++) {
      try {
        const out = await CALL[id](p, model, opt);
        if (attempt < retries && [500, 502, 503, 504].includes(out.res.status)) {
          p.retries = (p.retries ?? 0) + 1;
          await sleep(backoffMs * (attempt + 1));
          continue;
        }
        return out;
      } catch (e) {
        if (attempt >= retries || e?.name === "TimeoutError") throw e;
        p.retries = (p.retries ?? 0) + 1;
        await sleep(backoffMs * (attempt + 1));
      }
    }
  }

  return {
    /** יש לפחות ספק אחד שמוגדר ופעיל כרגע (לא בהפסקה ולא מוגבל) */
    ready: () => ids.some((id) => usableNow(id) === "ready"),
    /** יש לפחות ספק אחד שמוגדר לו מפתח (גם אם כרגע בהפסקה) */
    configured: () => isOn() && ids.some((id) => !!st[id].key),
    status: () =>
      ids.map((id) => ({ id, configured: !!st[id].key, model: st[id].models[0] || "", state: usableNow(id), usedToday: st[id].day === dayKey() ? st[id].used : 0, rpd: Number.isFinite(st[id].lim.rpd) ? st[id].lim.rpd : null, failures: st[id].failures })),

    /**
     * @param {{system:string,user:string,json?:boolean,maxTokens?:number,temperature?:number,timeoutMs?:number,only?:string[]}} o
     * מנסה את הספקים לפי הסדר. זורק AiUnavailable אם אף אחד לא ענה.
     */
    async chat(o) {
      const opt = { json: false, maxTokens: 450, temperature: 0.6, timeoutMs: 15_000, ...o, system: redact(o.system), user: redact(o.user) };
      let pool = o.only ? ids.filter((id) => o.only.includes(id)) : ids;
      // שלב 69: תמונה נשלחת רק ל-Gemini (Groq לא מקבל תמונות, ו-Anthropic בתשלום)
      if (o.image) pool = pool.filter((id) => id === "gemini");
      let lastErr = null;
      const trace = []; // שלב 106: מה בפועל נוסה, לאבחון
      // שלב 82: מכסת AI יומית לפי תפקיד. חריגה זורקת, והקוראים חוזרים למחולל המקומי
      if (pool.length) takeAiQuotaFromContext();
      let stop = false;
      for (const id of pool) {
        if (stop) break;
        if (usableNow(id) !== "ready") {
          trace.push(`${id}:skip(${usableNow(id)})`);
          continue;
        }
        const p = st[id];
        try {
          if (id === "anthropic") requireAiBudget();
        } catch (e) {
          lastErr = e;
          continue;
        }
        let redo = false;
        for (let round = 0; round < 2; round++) {
        redo = false;
        let any = false;
        let all404 = true;
        const list = [...new Set([...(p.found || []), ...p.models])];
        for (const [mi, model] of list.entries()) {
          any = true;
          p.stamps.push(now());
          p.used++;
          try {
            // שלב 84: ניסיון חוזר אחד לאותו ספק בתקלה זמנית (5xx או רשת), עם המתנה קצרה, לפני מעבר לספק הבא
            const { res, read } = await callWithRetry(id, p, model, opt);
            trace.push(`${id}/${model}:${res.status}${res.ok ? "" : await errBody(res)}`);
            if (res.status !== 404) all404 = false;
            if (res.status === 404) {
              lastErr = new Error(`${id}/${model} HTTP 404`);
              continue; // דגם שלא קיים: הבא אחריו
            }
            if (res.status === 429) {
              const ra = Number(res.headers?.get?.("retry-after"));
              cool(id, Math.min(Math.max(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000, 5_000), 15 * 60_000), "rate-limit");
              lastErr = new Error(`${id} HTTP 429`);
              break;
            }
            if (res.status === 401 || res.status === 403) {
              cool(id, 10 * 60_000, "auth");
              lastErr = new Error(`${id} HTTP ${res.status}`);
              break;
            }
            if (!res.ok) {
              p.failures++;
              lastErr = new Error(`${id} HTTP ${res.status}`);
              all404 = false;
              if (res.status >= 500 && mi < list.length - 1) continue; // שלב 107: דגם עמוס (503): מנסים את הבא לפני שמוותרים על הספק
              cool(id, res.status >= 500 ? 30_000 : 10_000, "cooling");
              break;
            }
            const text = String((await read()) ?? "").trim();
            if (text.length < 2) {
              lastErr = new Error(`${id} empty`); // למשל חסימת בטיחות: עוברים לספק הבא, בלי הפסקה
              break;
            }
            p.failures = 0;
            return { text, provider: id, model };
          } catch (e) {
            all404 = false;
            if (e?.code === "BUSY") {
              lastErr = e; // התור מלא: זו לא תקלה של הספק, ולכן לא מכניסים אותו להפסקה
              stop = true;
              break;
            }
            p.failures++;
            cool(id, 30_000, "cooling");
            lastErr = e;
            all404 = false;
            break;
          }
        }
        if (id === "gemini" && any && all404 && round === 0 && now() - (p.discoveredAt || 0) > 10 * 60_000) {
          p.discoveredAt = now();
          const found = await discoverGemini(p);
          trace.push(`discover:${found.join("|") || "none"}`);
          if (found.length) {
            p.found = found;
            redo = true;
          }
        }
        if (any && all404 && !redo) cool(id, 5 * 60_000, "cooling"); // כל הדגמים 404 וגם הגילוי לא מצא: לא פונים שוב כל בקשה
        if (!redo || stop) break;
        }
      }
      // שלב 105: כשאף ספק לא נוסה, הסיבה נרשמת במפורש (מצב כל ספק ואם השליחה החוצה פתוחה), ולא רק "אין ספק"
      const why = ids.map((id) => `${id}:${usableNow(id)}`).join(",");
      const err = new AiUnavailable(lastErr ? `no provider answered (${lastErr.message}; trace=${trace.join(",") || "-"})` : `no AI provider available (external=${isOn() ? "on" : "off"}; ${why}; pool=${pool.join("|") || "-"}; trace=${trace.join(",") || "-"})`);
      throw err;
    },
  };
}

/** מחלץ JSON מתשובת מודל (גם כשהיא עטופה בטקסט או בגדרות קוד). מחזיר null אם אין. */
export function extractJson(text) {
  const raw = String(text ?? "");
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(raw.slice(a, b + 1));
  } catch {
    return null;
  }
}

let shared = null;
/** הנתב של האתר, נבנה לפי config פעם אחת. בבדיקות משתמשים ב-createAiRouter ישירות או ב-setSharedRouter. */
export function sharedRouter() {
  return (shared ||= routerFromConfig(config.ai));
}
export function routerFromConfig(ai = {}, extra = {}) {
  return createAiRouter({
    keys: {
      get gemini() {
        return ai.gemini?.key;
      },
      get groq() {
        return ai.groq?.key;
      },
      get anthropic() {
        return ai.key;
      },
    },
    models: {
      get gemini() {
        return ai.gemini?.model;
      },
      get groq() {
        return ai.groq?.model;
      },
      get anthropic() {
        return ai.model;
      },
    },
    order: ai.order,
    external: () => ai.external !== false && !noExternalAi(), // שלב 92: מצב פרטיות מוגבר
    limits: ai.limits || {},
    ...extra,
  });
}
/** יש ספק AI זמין כרגע (Gemini, Groq או Anthropic). בלי אף אחד, היצירה נשארת במחולל התבניות המקומי. */
export const aiReady = () => sharedRouter().ready();
/** הוגדר לפחות מפתח אחד (גם אם כרגע בהפסקה): לתצוגות מצב והגדרות */
export const aiConfigured = () => sharedRouter().configured();
export const setSharedRouter = (r) => {
  shared = r;
};
