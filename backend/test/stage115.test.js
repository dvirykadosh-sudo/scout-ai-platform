// שלב 115: חקירת נושא ברשת (ויקיפדיה ויוטיוב) עם קישורים אמיתיים בלבד
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { researchTopic, researchable, related, titleCandidates, clearResearchCache, youtubeSearchUrl } from "../src/research.js";
import { startEnv } from "./helpers/cal76-env.js";

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const JAPAN = { pageid: 1, title: "יפן", extract: "יפן היא מדינת אי במזרח אסיה, שבירתה טוקיו. היא מורכבת מארבעה איים עיקריים והיא ידועה בתרבותה העשירה ובמסורת הציור והכתיבה שלה.", fullurl: "https://he.wikipedia.org/wiki/יפן" };
// תשובת ויקיפדיה לבקשת titles: ערכים שלא קיימים מסומנים missing, ושאר הכותרות מוחזרות
const wikiFor = (url) => {
  const titles = decodeURIComponent(new URL(url).searchParams.get("titles") || "").split("|");
  const pages = {};
  titles.forEach((t, i) => (pages[t === "יפן" ? "1" : `-${i + 1}`] = t === "יפן" ? JAPAN : { title: t, missing: "" }));
  return { query: { pages } };
};
const YT = { items: [{ id: { videoId: "CSSnD9b1VUQ" }, snippet: { title: "איך מציירים מקדש יפני", channelTitle: "ציירים" } }, { id: { videoId: "bad" }, snippet: { title: "מזהה לא תקין", channelTitle: "x" } }, { id: { videoId: "aaaaaaaaaaa" }, snippet: { title: "", channelTitle: "x" } }] };

function fakeFetch(calls = []) {
  return async (url) => {
    calls.push(String(url));
    if (String(url).includes("wikipedia.org")) return json(wikiFor(String(url)));
    if (String(url).includes("googleapis.com/youtube")) return json(YT);
    throw new Error("unexpected " + url);
  };
}

describe("שלב 115: חקירת נושא", () => {
  beforeEach(() => clearResearchCache());

  it("ויקיפדיה: מחזיר תקציר וקישור לערך, בלי מפתח יוטיוב רק קישור חיפוש", async () => {
    const calls = [];
    const r = await researchTopic("טיסה ליפן", { fetchImpl: fakeFetch(calls), env: {} });
    assert.equal(r.summary.title, "יפן");
    assert.match(r.summary.url, /^https:\/\/he\.wikipedia\.org\//);
    assert.deepEqual(r.videos, []);
    assert.equal(r.searchUrl, youtubeSearchUrl("טיסה ליפן"));
    assert.ok(!calls.some((u) => u.includes("googleapis")), "בלי מפתח לא קוראים ליוטיוב");
  });

  it("עם מפתח: סרטונים עם מזהה תקין בלבד, והמפתח לא מופיע בפלט", async () => {
    const r = await researchTopic("יפן", { fetchImpl: fakeFetch(), env: { YOUTUBE_API_KEY: "SECRETKEY123" } });
    assert.equal(r.videos.length, 1);
    assert.equal(r.videos[0].url, "https://www.youtube.com/watch?v=CSSnD9b1VUQ");
    assert.ok(!JSON.stringify(r).includes("SECRETKEY123"));
  });

  it("מטמון: אותו נושא לא קורא שוב לרשת", async () => {
    const calls = [];
    await researchTopic("יפן", { fetchImpl: fakeFetch(calls), env: {} });
    const n = calls.length;
    await researchTopic("יפן", { fetchImpl: fakeFetch(calls), env: {} });
    assert.equal(calls.length, n);
  });

  it("כשל ברשת לא זורק: מחזיר מחקר ריק עם קישור חיפוש", async () => {
    const r = await researchTopic("יפן", { fetchImpl: async () => { throw new Error("offline"); }, env: { YOUTUBE_API_KEY: "K" } });
    assert.equal(r.summary, null);
    assert.deepEqual(r.videos, []);
    assert.ok(r.searchUrl);
  });

  it("נושא בסלנג בלי ערך בשם מדויק לא מקבל ערך אקראי", async () => {
    const r = await researchTopic("למה כולם בפלאפון", { fetchImpl: fakeFetch(), env: {} });
    assert.equal(r.summary, null);
  });

  it("חיפוש לפי כותרת מדויקת בלבד: אין חיפוש חופשי, והמילה האחרונה עדיפה", async () => {
    const calls = [];
    await researchTopic("טיסה ליפן", { fetchImpl: fakeFetch(calls), env: {} });
    const u = new URL(calls.find((c) => c.includes("wikipedia.org")));
    assert.equal(u.searchParams.get("generator"), null);
    assert.deepEqual(titleCandidates("טיסה ליפן").slice(0, 3), ["טיסה ליפן", "ליפן", "יפן"]);
  });

  it("דף פירושונים לא נבחר", async () => {
    const f = async () => json({ query: { pages: { 5: { title: "יפן", extract: "יפן יכול להתייחס ל: מדינה, שם פרטי ועוד הרבה דברים אחרים שונים", fullurl: "https://he.wikipedia.org/wiki/x", pageprops: { disambiguation: "" } } } } });
    assert.equal((await researchTopic("יפן", { fetchImpl: f, env: {} })).summary, null);
  });

  it("related מתעלם מאות יחס בתחילת מילה", () => {
    assert.ok(related("טיסה ליפן", "יפן היא מדינה"));
    assert.ok(!related("גבולות", "יפן היא מדינה"));
  });

  it("נושאים אישיים, ארוכים או מציין מקום לא יוצאים מהשרת", async () => {
    for (const t of ["dvir@example.com", "050-1234567", "https://x.co", "א".repeat(90), "נושא לבחירתך", "פעולת חירום", "א"]) assert.equal(researchable(t), false, t);
    const calls = [];
    assert.equal(await researchTopic("dvir@example.com", { fetchImpl: fakeFetch(calls), env: {} }), null);
    assert.equal(calls.length, 0);
  });

  it("RESEARCH=0 מכבה את החקירה", async () => {
    assert.equal(await researchTopic("יפן", { fetchImpl: fakeFetch(), env: { RESEARCH: "0" } }), null);
  });

  it("המחקר נשמר עם הפעולה ומוחזר בקריאה", async () => {
    const env = await startEnv();
    try {
      const { insertActivity, getActivity } = await import("../src/activities.js");
      const id = insertActivity(env.db, {
        title: "בדיקה", durationMin: 10, ageGroup: "כיתה ז' - מעורב", leadingValue: "ערך", equipment: "אין", safetyNotes: "אין",
        stages: [], tags: [], methods: [], research: { topic: "יפן", summary: null, videos: [], searchUrl: "https://www.youtube.com/results?search_query=%D7%99%D7%A4%D7%9F" },
      });
      assert.equal(getActivity(env.db, id).research.topic, "יפן");
      const other = insertActivity(env.db, { title: "ב", durationMin: 10, ageGroup: "כיתה ז' - מעורב", leadingValue: "ערך", equipment: "אין", safetyNotes: "אין", stages: [], tags: [], methods: [] });
      assert.equal(getActivity(env.db, other).research, null);
    } finally { env.close(); }
  });
});
