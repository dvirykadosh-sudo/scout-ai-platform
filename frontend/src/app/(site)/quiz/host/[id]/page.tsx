import { HostConsole } from "@/components/quiz80/HostConsole";

export const metadata = { title: "מסוף משחק חי", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <>
      <h1 className="sr-only">מסוף משחק חי</h1>
      <HostConsole />
    </>
  );
}
