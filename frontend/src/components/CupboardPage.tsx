"use client";

// שלב 77: ארון הציוד והלוגיסטיקה. הטאב הראשון הוא "מה אפשר להפעיל" (המסך הוותיק, פתוח לכולם),
// ושאר הטאבים (מלאי, השאלות, קניות, אריזה, ערכות, תוויות, בדיקת שטח, דוחות) דורשים התחברות.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, type CbItem, type Scope } from "@/lib/cb77";
import { FieldCheck } from "./cb77/FieldCheck";
import { Inventory } from "./cb77/Inventory";
import { ItemDetail } from "./cb77/ItemDetail";
import { ItemModal } from "./cb77/ItemModal";
import { Kits } from "./cb77/Kits";
import { Labels } from "./cb77/Labels";
import { Loans } from "./cb77/Loans";
import { Packing } from "./cb77/Packing";
import { Reports } from "./cb77/Reports";
import { ScanModal } from "./cb77/Scan";
import { Shopping } from "./cb77/Shopping";
import { useCupboard } from "./cb77/useCb";
import { WhatCanRun } from "./cb77/WhatCanRun";
import { useAuth } from "./Providers";
import { Skeleton } from "./ui";

const TABS = [
  { id: "what", label: "מה אפשר להפעיל", open: true },
  { id: "stock", label: "מלאי" },
  { id: "loans", label: "השאלות" },
  { id: "shop", label: "קניות ותקציב" },
  { id: "pack", label: "אריזה" },
  { id: "kits", label: "ערכות" },
  { id: "labels", label: "תוויות" },
  { id: "field", label: "בדיקת שטח" },
  { id: "reports", label: "דוחות" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const isTab = (v: string | null): v is TabId => TABS.some((t) => t.id === v);

export function CupboardPage() {
  const { token, ready } = useAuth();
  const cb = useCupboard();
  const [tab, setTab] = useState<TabId>("what");
  const [openId, setOpenId] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ item: CbItem | null; scope: Scope } | null>(null);
  const [scan, setScan] = useState(false);
  const [deep, setDeep] = useState<number | null>(null);

  // קישור ישיר: /cupboard?item=12 (מתווית QR) או ?tab=loans
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const t = p.get("tab");
    const item = p.get("item");
    if (item && /^\d{1,9}$/.test(item)) {
      setDeep(Number(item));
      setTab("stock");
    } else if (isTab(t)) setTab(t);
  }, []);

  // פותחים את הפריט מהקישור רק אחרי שהארון נטען (צריך התחברות)
  useEffect(() => {
    if (deep !== null && cb.loaded && cb.me) {
      setOpenId(deep);
      setDeep(null);
    }
  }, [deep, cb.loaded, cb.me]);

  const pick = useCallback((t: TabId) => {
    setTab(t);
    try {
      window.history.replaceState(null, "", t === "what" ? window.location.pathname : `${window.location.pathname}?tab=${t}`);
    } catch {
      /* ignore */
    }
  }, []);

  const needLogin = TABS.find((t) => t.id === tab && !("open" in t && t.open)) !== undefined && !token;

  return (
    <div className="cb77-hub">
      <nav className="cb77-tabs no-print" aria-label="חלקי ארון הציוד">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`btn${tab === t.id ? " btn-primary" : ""}`} aria-pressed={tab === t.id} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "what" && <WhatCanRun />}

      {tab !== "what" && !ready && <Skeleton lines={3} label="טוען" />}
      {tab !== "what" && ready && needLogin && (
        <section className="card glass">
          <p>הארון והלוגיסטיקה (מלאי, השאלות, קניות ועוד) זמינים למדריכים מחוברים.</p>
          <p>
            <Link className="btn btn-primary" href="/account">
              התחברות
            </Link>
          </p>
        </section>
      )}

      {tab !== "what" && token && (
        <>
          {cb.me && (
            <p className="hint no-print" role="status">
              התפקיד שלכם בארון: <strong>{ROLE_LABEL[cb.me.role]}</strong>
              {cb.me.role === "viewer" ? ". אפשר לצפות בארון השבט, ולנהל ארון אישי." : ""}
            </p>
          )}
          {cb.error && !cb.loaded && (
            <p className="error-box" role="alert">
              {cb.error}
            </p>
          )}
          {tab === "stock" && <Inventory cb={cb} onOpen={setOpenId} onAdd={(scope) => setEdit({ item: null, scope })} onScan={() => setScan(true)} />}
          {tab === "loans" && <Loans cb={cb} onOpen={setOpenId} />}
          {tab === "shop" && <Shopping cb={cb} onOpen={setOpenId} />}
          {tab === "pack" && <Packing cb={cb} />}
          {tab === "kits" && <Kits cb={cb} onOpen={setOpenId} />}
          {tab === "labels" && <Labels cb={cb} />}
          {tab === "field" && <FieldCheck cb={cb} />}
          {tab === "reports" && <Reports cb={cb} onOpen={setOpenId} />}

          <ItemDetail id={openId} onClose={() => setOpenId(null)} cb={cb} onEdit={(item) => setEdit({ item, scope: item.scope })} />
          <ItemModal
            open={edit !== null}
            onClose={() => setEdit(null)}
            item={edit?.item ?? null}
            me={cb.me}
            token={token}
            defaultScope={edit?.scope}
            onSaved={(id) => {
              void cb.reload();
              setOpenId(id);
            }}
          />
          <ScanModal
            open={scan}
            onClose={() => setScan(false)}
            onFound={(id) => {
              setScan(false);
              setOpenId(id);
            }}
          />
        </>
      )}
    </div>
  );
}
