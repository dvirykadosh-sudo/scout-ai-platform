import type { Metadata } from "next";
import { QrPrint } from "@/components/s95/QrPrint";

export const metadata: Metadata = { title: "קוד QR לשבט", description: "קוד QR להדפסה שמוביל למחולל הפעולות: לשלט במועדון, להזמנה להורים ולמדריכים חדשים.", robots: { index: false, follow: true } };

export default function Page() {
  return (
    <>
      <h1>קוד QR לשבט</h1>
      <p className="lead">מדפיסים ותולים במועדון או שולחים למדריכים חדשים. הסריקה פותחת את האתר.</p>
      <QrPrint />
    </>
  );
}
