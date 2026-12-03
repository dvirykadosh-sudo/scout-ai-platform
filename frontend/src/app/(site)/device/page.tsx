import type { Metadata } from "next";
import { DevicePage } from "@/components/s85/DevicePage";

export const metadata: Metadata = { title: "האתר במכשיר שלי", description: "פעולות שמורות לעבודה בלי קליטה, שינויים שמחכים, התראות, התקנה כאפליקציה ומחיקת המטמון המקומי.", robots: { index: false } };

export default function Page() {
  return <DevicePage />;
}
