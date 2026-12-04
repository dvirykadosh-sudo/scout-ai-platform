"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";
import { Generator } from "./Generator";
import { HomeWelcome } from "./HomeHero";
import { HomeTabs, useHomeTab } from "./HomeParts";
import { QuickStart } from "./QuickStart";
import { LastDocHero } from "./Polish";
import { HomeHow } from "./lux/HomeHow";
import { TodayCard } from "./lux/TodayCard";
import { Skeleton } from "./ui";
import { SpatialCommand } from "./v21/SpatialCommand";
import { NowStrip } from "./s87/NowStrip";

// שלב 66 (ממצא 89): מה שאינו חלק מהמסך הראשון נטען אחרי שהדף עלה, כדי שהטופס יופיע מהר ויהיה אינטראקטיבי קודם.
// רובם מופיעים ממילא רק אחרי שליפת נתונים או בלשונית אחרת. כפתור הסיור והבאנרים יופיעו רגע אחרי שהדף נטען.
const AnnouncementsBanner = dynamic(() => import("./CommunityParts").then((m) => m.AnnouncementsBanner), { ssr: false });
const NextStepCard = dynamic(() => import("./PilotParts").then((m) => m.NextStepCard), { ssr: false });
const UpcomingCard = dynamic(() => import("./WriteV36").then((m) => m.UpcomingCard), { ssr: false });
const TourButton = dynamic(() => import("./WriteFinal").then((m) => m.TourButton), { ssr: false });
const RemindersBanner = dynamic(() => import("./RemindersBanner").then((m) => m.RemindersBanner), { ssr: false });
const ThisWeek = dynamic(() => import("./ThisWeek").then((m) => m.ThisWeek), { ssr: false });
const HomeInspiration = dynamic(() => import("./HomeHero").then((m) => m.HomeInspiration), { ssr: false });
// שלב 67: מנהרת הכרטיסים התלת-ממדית נטענת אחרי הדף, כמו שאר מה שמתחת לקפל
const HomeTunnel = dynamic(() => import("./v21/HomeTunnel").then((m) => m.HomeTunnel), { ssr: false });

/** מבנה דף הבית: ברכה, שלוש פעולות עיקריות, ולשוניות שמפרידות בין האזורים. */
export function HomeShell() {
  const [tab, setTab] = useHomeTab();
  const goCreate = () => {
    setTab("create");
    window.setTimeout(() => document.getElementById("step-title")?.focus(), 80);
  };
  return (
    <>
      <HomeWelcome />
      <LastDocHero />
      <TodayCard />
      <NowStrip />
      {/* שלב 131: "מה רוצים לעשות היום?" (HomeMenu) הציג את אותם שלושה יעדים כמו מרכז הפיקוד, ולכן הוסר מהדף. הרכיב עצמו נשאר ב-HomeParts. */}
      <SpatialCommand onCreate={goCreate} />
      <div className="home-tour">
        <TourButton kind="home" />
      </div>
      <NextStepCard />
      <UpcomingCard />
      <AnnouncementsBanner />
      <HomeTabs
        active={tab}
        setActive={setTab}
        create={
          <>
            <Suspense fallback={<Skeleton lines={3} inline />}>
              <QuickStart />
            </Suspense>
            <Suspense fallback={<Skeleton lines={5} />}>
              <Generator />
            </Suspense>
          </>
        }
        ideas={<HomeInspiration />}
        week={
          <>
            <RemindersBanner />
            <ThisWeek />
          </>
        }
      />
      <HomeTunnel />
      <HomeHow />
    </>
  );
}
