import LiveBackdrop from "@/components/LiveBackdrop";
import DesignFX from "@/components/DesignFX";
import type { Metadata, Viewport } from "next";
import "@fontsource/heebo/hebrew-400.css";
import "@fontsource/heebo/latin-400.css";
import "@fontsource/heebo/hebrew-500.css";
import "@fontsource/heebo/latin-500.css";
import "@fontsource/heebo/hebrew-700.css";
import "@fontsource/heebo/latin-700.css";
import "@fontsource/heebo/hebrew-800.css";
import "@fontsource/heebo/latin-800.css";
import "@fontsource/rubik/hebrew-500.css";
import "@fontsource/rubik/latin-500.css";
import "@fontsource/rubik/hebrew-700.css";
import "@fontsource/rubik/latin-700.css";
import "@fontsource/suez-one/hebrew-400.css";
import "@fontsource/suez-one/latin-400.css";
import "./globals.css";
import "../styles/tailwind.css";
import "../styles/tokens.css";
import "../styles/shell.css";
import "../styles/dashboard.css";
import "../styles/wa.css";
import "../styles/login.css";
import "../styles/design.css";
import "../styles/lux-site.css";
import "../styles/lux-motion.css";
import "../styles/lux-features.css";
import "../styles/lux-intro.css";
import "../styles/lux-flow.css";
import "../styles/lux-eagle.css";
import "../styles/v21.css";
import "../styles/maoz68.css";
import "../styles/maoz69.css";
import "../styles/maoz70.css";
import "../styles/maoz71.css";
import "../styles/maoz72.css";
import "../styles/maoz74.css";
import "../styles/maoz75.css";
import "../styles/maoz76.css";
import "../styles/maoz77.css";
import "../styles/maoz78.css";
import "../styles/maoz79.css";
import "../styles/maoz80.css";
import "../styles/maoz81.css";
import "../styles/maoz82.css";
import "../styles/maoz83.css";
import "../styles/maoz84.css";
import "../styles/maoz85.css";
import "../styles/maoz86.css";
import "../styles/system87.css";
import "../styles/perf89.css";
import "../styles/learn96.css";
import "../styles/upgrade127.css";
import { Providers } from "@/components/Providers";
import { EagleIntroGate } from "@/components/lux/EagleIntroGate";
import { A11yHelpers } from "@/components/a86/A11yHelpers";
import { PwaSupport } from "@/components/PwaSupport";
import { Shortcuts } from "@/components/Shortcuts";
import { INDEXING, siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const DESC = "מחולל פעולות חכם למדריכי שבט מעוז: יצירת פעולות בחמישה שלבים, מאגר פעולות, מצב הדרכה בשטח וייצוא ל-Word.";
const BING = process.env.BING_SITE_VERIFICATION;
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "מחולל פעולות | שבט מעוז", template: "%s | מחולל פעולות" },
  manifest: "/manifest.webmanifest",
  description: DESC,
  applicationName: "מחולל פעולות",
  // שלב 85: התקנה כאפליקציה גם באייפון (מסך הבית, שורת מצב, אייקון)
  appleWebApp: { capable: true, title: "מחולל פעולות", statusBarStyle: "black-translucent" },
  // שלב 129: קישורי אייקון מפורשים (בלי זה הדף לא הכריז על אייקון, ודפדפנים ביקשו favicon.ico וקיבלו 404)
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-192.v2.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
  alternates: { canonical: "./" },
  robots: INDEXING ? { index: true, follow: true, googleBot: { index: true, follow: true, "max-snippet": -1, "max-image-preview": "large" } } : { index: false, follow: false },
  openGraph: { type: "website", locale: "he_IL", siteName: "מחולל פעולות | שבט מעוז", description: DESC, images: [{ url: "/logo-maoz-640.v2.webp", width: 640, height: 640, type: "image/webp", alt: "לוגו שבט מעוז" }] },
  twitter: { card: "summary", description: DESC },
  verification: { ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}), ...(BING ? { other: { "msvalidate.01": BING } } : {}) },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0B0D12", viewportFit: "cover" };

// Applies saved accessibility settings before first paint, so there is no flash.
const initScript = `try{var d=document.documentElement;if(localStorage.getItem('scout.hc')==='1'||(localStorage.getItem('scout.hc')===null&&window.matchMedia('(prefers-contrast: more)').matches))d.classList.add('hc');if(localStorage.getItem('scout.comfy')==='1')d.classList.add('comfy');var sv=localStorage.getItem('scout.saver');if(sv==='1'||(sv===null&&navigator.connection&&navigator.connection.saveData))d.classList.add('saver');if(localStorage.getItem('scout.large')==='1')d.classList.add('large');var lt=localStorage.getItem('scout.lite');var nv=navigator;if(lt==='1'||(lt===null&&((nv.deviceMemory&&nv.deviceMemory<=2)||(nv.hardwareConcurrency&&nv.hardwareConcurrency<=2&&nv.deviceMemory&&nv.deviceMemory<=4)||(nv.connection&&/(^|-)2g$/.test(nv.connection.effectiveType||'')))))d.classList.add('lite');if(localStorage.getItem('scout.compact')==='1')d.classList.add('compact');d.dataset.panel=localStorage.getItem('scout.panel')==='light'?'light':'dark';var h=new Date().getHours();d.dataset.tod=h<5||h>=21?'night':h<11?'morning':h<17?'day':'evening';var pl=localStorage.getItem('scout.palette');if(pl==='blue'||pl==='green'||pl==='fire'||pl==='tribe'){d.dataset.palette=pl;if(pl==='tribe'){var tp=JSON.parse(localStorage.getItem('scout.tribe.pal')||'null');if(tp&&tp.a){var m={'--pal-a':'a','--pal-b':'b','--pal-ink':'ink','--pal-glow':'glow','--pal-wa':'wa','--pal-wb':'wb','--pal-wc':'wc'};for(var k in m)d.style.setProperty(k,tp[m[k]])}}}var cf=JSON.parse(localStorage.getItem('scout.comfort')||'null');if(cf){if(/^(115|130|150|175|200)$/.test(cf.fs))d.dataset.fs=cf.fs;if(cf.motion==='calm'||cf.motion==='off')d.dataset.motion=cf.motion;if(cf.cvd)d.dataset.cvd='1';if(cf.dyslexia)d.dataset.dys='1';if(cf.plain)d.dataset.plain='1';if(cf.toastHold)d.dataset.toasthold='1'}if(!(cf&&cf.motion)&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)d.dataset.motion='calm';var t=localStorage.getItem('scout.theme');var hh=new Date().getHours();if(t==='light'||(t!=='dark'&&(localStorage.getItem('scout.theme.hours')==='1'?(hh>=7&&hh<19):window.matchMedia('(prefers-color-scheme: light)').matches)))d.classList.add('light')}catch(e){}`;

const SITE_LD = () => {
  const base = siteUrl();
  return [
    { "@context": "https://schema.org", "@type": "Organization", name: "שבט מעוז", alternateName: "מחולל פעולות", url: base, logo: `${base}/logo-maoz-640.v2.webp`, areaServed: "ראשון לציון" },
    { "@context": "https://schema.org", "@type": "WebSite", name: "מחולל פעולות | שבט מעוז", url: base, inLanguage: "he", potentialAction: { "@type": "SearchAction", target: `${base}/library?q={search_term_string}`, "query-input": "required name=search_term_string" } },
  ];
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initScript }} />
        {INDEXING && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_LD()).replace(/</g, "\\u003c") }} />}
      </head>
      <body>
        <Providers>
          <LiveBackdrop />
          <DesignFX />
          <PwaSupport />
          <A11yHelpers />
          <EagleIntroGate />
          <Shortcuts />
          {children}
        </Providers>
      </body>
    </html>
  );
}
