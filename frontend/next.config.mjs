/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // שלב 63: לא מכריזים על הטכנולוגיה בכותרת X-Powered-By
  poweredByHeader: false,
  // לא ליצור קבצי AGENTS.md אוטומטית
  agentRules: false,
  // לפריסה ציבורית נבנה לתיקייה נפרדת (.next-prod) כדי לא להפריע לריצה המקומית
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // שלב 64: קבצים עם גרסה בשם (למשל logo-maoz-320.v2.webp) נשמרים בדפדפן שנה. כשמחליפים תמונה מעלים את מספר הגרסה בשם.
  // שלב 95: כתובות ישנות או נפוצות מופנות לכתובת הקבועה (301), כדי שקישורים ישנים וחיפוש לא יתקלו ב-404
  async redirects() {
    return [
      { source: "/activity/:id(\\d+)", destination: "/library/:id", permanent: true },
      { source: "/activities/:id(\\d+)", destination: "/library/:id", permanent: true },
      { source: "/actions/:id(\\d+)", destination: "/library/:id", permanent: true },
      { source: "/faq", destination: "/help", permanent: true },
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/home", destination: "/", permanent: true },
    ];
  },
  async headers() {
    const year = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    const week = [{ key: "Cache-Control", value: "public, max-age=604800" }];
    return [
      { source: "/logo-maoz-320.v2.webp", headers: year },
      { source: "/logo-maoz-640.v2.webp", headers: year },
      { source: "/icon-192.v2.png", headers: year },
      { source: "/icon-192.png", headers: week },
      { source: "/icon-512.v2.png", headers: year },
      { source: "/icon-384.v2.png", headers: year },
      { source: "/icon-512.png", headers: week },
      { source: "/icon-maskable-512.png", headers: week },
    ];
  },
};
export default nextConfig;
