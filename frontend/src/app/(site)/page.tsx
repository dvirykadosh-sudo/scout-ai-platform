import { Suspense } from "react";
import { HomeShell } from "@/components/HomeShell";
import { NightHero } from "@/components/NightHero";

// עמוד הבית: שער כהה בסגנון Bento Glass (עיצוב בקובץ globals.css, בלוק "עמוד הבית"). כל הכלים נשארים בדיוק כמו קודם.

export default function HomePage() {
  return (
    <div className="lux-home">
      <NightHero />
      <Suspense fallback={null}>
        <HomeShell />
      </Suspense>
    </div>
  );
}
