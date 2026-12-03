import { DepthLayers } from "@/components/Depth3D";
import { BottomNav, Effects, Splash } from "@/components/Polish";
import { SiteFooter, SiteHeader } from "@/components/Chrome";
import { ServerWake } from "@/components/p89/ServerWake";
import { StatusBanners } from "@/components/p89/StatusBanners";
import { LazyExtras, LazyPalette, LazyTip } from "@/components/p89/LayoutLazy";
import { SiteMonitor } from "@/components/Monitor54";
import { SiteShell } from "@/components/shell/SiteShell";
import { LuxRoot } from "@/components/lux/LuxRoot";

const SHELL_INIT = `try{var d=document.documentElement,v=JSON.parse(localStorage.getItem('scout.shell')||'{}');d.dataset.shell='on';d.dataset.sb=v.collapsed===true?'closed':'open';d.dataset.dock=v.dock===false?'off':'on'}catch(e){document.documentElement.dataset.shell='on'}`;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    // טבלת פריסה: בהדפסה ה-thead (הלוגו הקבוע) חוזר בראש כל עמוד. במסך כל האלמנטים הם בלוקים רגילים.
    <table className="print-shell" role="presentation">
      <thead className="print-brand" aria-hidden="true">
        <tr>
          <td>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img decoding="async" fetchPriority="low" src="/logo-maoz-320.v1.webp" alt="" width={64} height={64} />
            <span>שבט מעוז · מחולל פעולות</span>
          </td>
        </tr>
      </thead>
      <tbody className="print-body">
        <tr>
          <td>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img decoding="async" fetchPriority="low" className="print-wm" src="/logo-maoz-640.v1.webp" alt="" aria-hidden="true" />
            {/* שלב 89: סימון המעטפת לפני הציור הראשון. בלי זה הכותרת מצוירת קודם בגובה מלא ואז מתכווצת (CLS של 0.44 בכל עמוד) */}
            <script dangerouslySetInnerHTML={{ __html: SHELL_INIT }} />
            <a className="skip-link" href="#main">
              דלג לתוכן הראשי
            </a>
            <Effects />
            <DepthLayers />
            <SiteHeader />
            <SiteShell />
            <LuxRoot />
            <ServerWake />
            <StatusBanners />
            <LazyPalette />
            <SiteMonitor />
            <main id="main" tabIndex={-1} className="page lux">
              {children}
              <LazyTip />
            </main>
            <LazyExtras />
            <SiteFooter />
            <BottomNav />
            <Splash />
          </td>
        </tr>
      </tbody>
    </table>
  );
}
