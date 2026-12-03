import { NotFoundView } from "@/components/NotFoundView";

// שלב 129: notFound() מתוך עמוד באתר מוצג בתוך ה-main של האתר, ולכן כאן בלי main נוסף (נמצא ב-axe כ-landmark כפול).
export default function SiteNotFound() {
  return <NotFoundView landmark={false} />;
}
