import { NotFoundView } from "@/components/NotFoundView";

// שלב 95: 404 שעוזר. כתובת שלא קיימת בכלל מוצגת בלי מעטפת האתר, ולכן כאן העמוד הוא ה-main.
export default function NotFound() {
  return <NotFoundView landmark />;
}
