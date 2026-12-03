"use client";

// שלב 77: הוספה ועריכה של פריט בארון (כמות, מינימום, מקום, מחיר, תוקף, קבוצת ציוד ותמונה).
import { useEffect, useState } from "react";
import { api, errorMessage, fieldErrorLines } from "@/lib/api";
import type { CbItem, Scope } from "@/lib/cb77";
import { useToast } from "../Providers";
import { Field, Modal } from "../ui";
import { ItemPhoto, compressPhoto, uploadPhoto } from "./Photo";
import { toInt, type Me } from "./useCb";

interface Props {
  open: boolean;
  onClose: () => void;
  item: CbItem | null;
  me: Me | null;
  token: string | null;
  defaultScope?: Scope;
  onSaved: (id: number) => void;
}

export function ItemModal({ open, onClose, item, me, token, defaultScope = "mine", onSaved }: Props) {
  const toast = useToast();
  const [scope, setScope] = useState<Scope>("mine");
  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [qty, setQty] = useState("1");
  const [min, setMin] = useState("0");
  const [unit, setUnit] = useState("");
  const [price, setPrice] = useState("");
  const [location, setLocation] = useState("");
  const [expires, setExpires] = useState("");
  const [consumable, setConsumable] = useState(false);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [removePhoto, setRemovePhoto] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const canTribe = me?.role === "editor";

  useEffect(() => {
    if (!open) return;
    setErrors([]);
    setPhoto(null);
    setPreview("");
    setRemovePhoto(false);
    if (item) {
      setScope(item.scope);
      setName(item.name);
      setGroup(item.groupId ?? "none");
      setQty(String(item.qty));
      setMin(String(item.min));
      setUnit(item.unit);
      setPrice(item.price === null ? "" : String(item.price));
      setLocation(item.location);
      setExpires(item.expiresAt ?? "");
      setConsumable(item.consumable);
      setNote(item.note);
    } else {
      setScope(defaultScope === "tribe" && canTribe ? "tribe" : "mine");
      setName("");
      setGroup("");
      setQty("1");
      setMin("0");
      setUnit("");
      setPrice("");
      setLocation("");
      setExpires("");
      setConsumable(false);
      setNote("");
    }
  }, [open, item, defaultScope, canTribe]);

  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErrors([]);
    try {
      setPhoto(await compressPhoto(f));
      setRemovePhoto(false);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "לא הצלחנו לקרוא את התמונה"]);
    }
  };

  const save = async () => {
    if (!token) return;
    setBusy(true);
    setErrors([]);
    const priceNum = price.trim() === "" ? null : Number(price.replace(",", "."));
    const base = {
      name: name.trim(),
      qty: toInt(qty, -1),
      min: toInt(min, 0),
      unit: unit.trim(),
      price: priceNum !== null && Number.isFinite(priceNum) ? priceNum : null,
      location: location.trim(),
      note: note.trim(),
      expiresAt: expires || null,
      consumable,
      ...(group === "" ? {} : { groupId: group === "none" ? null : group }),
    };
    try {
      let id = item?.id ?? 0;
      if (item) await api(`/api/cupboard/items/${item.id}`, { method: "PATCH", token, body: { ...base, rev: item.rev } });
      else id = (await api<CbItem>("/api/cupboard/items", { method: "POST", token, body: { scope, ...base } })).id;
      if (photo) await uploadPhoto(id, photo, token);
      else if (removePhoto && item?.photoV) await api(`/api/cupboard/items/${id}/photo`, { method: "DELETE", token });
      toast(item ? "הפריט עודכן" : "הפריט נוסף לארון", { kind: "success" });
      onSaved(id);
      onClose();
    } catch (e) {
      const lines = fieldErrorLines(e);
      setErrors(lines.length ? lines : [e instanceof Error && !("status" in e) ? e.message : errorMessage(e)]);
    }
    setBusy(false);
  };

  const hasPhoto = !!preview || (!!item?.photoV && !removePhoto);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? "עריכת פריט" : "פריט חדש בארון"}
      wide
      footer={
        <>
          <button type="button" className="btn btn-primary" disabled={busy || name.trim().length < 2} onClick={save}>
            {busy ? "שומר..." : "שמירה"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
        </>
      }
    >
      {errors.length > 0 && (
        <div className="error-box" role="alert">
          <ul className="plain-list">
            {errors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="form-grid">
        {!item && (
          <Field label="באיזה ארון" htmlFor="cbi-scope" hint={scope === "tribe" ? "כל מדריכי השבט רואים וישאלו" : "רק אתם רואים"} className="span-2">
            <select id="cbi-scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)} disabled={!canTribe}>
              {canTribe && <option value="tribe">ארון השבט</option>}
              <option value="mine">הארון האישי שלי</option>
            </select>
          </Field>
        )}
        <Field label="שם הפריט" htmlFor="cbi-name" className="span-2">
          <input id="cbi-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="כמות" htmlFor="cbi-qty">
          <input id="cbi-qty" type="number" inputMode="numeric" min={0} max={100000} value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="מלאי מינימלי" htmlFor="cbi-min" hint="מתחתיו תגיע התראה. 0 = בלי התראה (חוץ מכשנגמר)">
          <input id="cbi-min" type="number" inputMode="numeric" min={0} max={100000} value={min} onChange={(e) => setMin(e.target.value)} />
        </Field>
        <Field label="איפה בארון" htmlFor="cbi-loc" hint="מדף, ארגז או קופסה. מופיע בחיפוש ובתוויות">
          <input id="cbi-loc" value={location} maxLength={80} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field label="יחידת מידה" htmlFor="cbi-unit" hint="למשל: יח׳, חבילה, גליל">
          <input id="cbi-unit" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} />
        </Field>
        <Field label="מחיר ליחידה (₪)" htmlFor="cbi-price" hint="לא חובה. משמש לתקציב ולרשימת הקניות">
          <input id="cbi-price" inputMode="decimal" value={price} maxLength={10} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="תוקף" htmlFor="cbi-exp" hint="לא חובה. תגיע תזכורת לפני שפג">
          <input id="cbi-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <Field label="קבוצת ציוד" htmlFor="cbi-group" hint="מחברת את הפריט לשיבוץ ביומן ולחיפוש פעולות. שיבוץ של הקבוצה ייבדק מול הכמות בארון" className="span-2">
          <select id="cbi-group" value={group} onChange={(e) => setGroup(e.target.value)}>
            {!item && <option value="">לפי השם (אוטומטי)</option>}
            <option value="none">בלי קבוצה</option>
            {me?.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </Field>
        <label className="check span-2">
          <input type="checkbox" checked={consumable} onChange={(e) => setConsumable(e.target.checked)} />
          <span>מתכלה (נגמר בשימוש, כמו דפים או דבק)</span>
        </label>
        <Field label="הערה" htmlFor="cbi-note" className="span-2">
          <textarea id="cbi-note" value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="field span-2">
          <label htmlFor="cbi-photo">תמונה (לא חובה)</label>
          <div className="cb77-photo-row">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img decoding="async" className="cb77-photo" src={preview} alt="התמונה שנבחרה" width={72} height={72} />
            ) : item && !removePhoto ? (
              <ItemPhoto id={item.id} v={item.photoV} token={token} size={72} alt="התמונה הנוכחית" />
            ) : (
              <span className="cb77-photo cb77-photo-empty" style={{ width: 72, height: 72 }} aria-hidden="true" />
            )}
            <input id="cbi-photo" type="file" accept="image/*" onChange={(e) => void pick(e.target.files?.[0])} aria-describedby="cbi-photo-hint" />
            {hasPhoto && (
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  setPhoto(null);
                  setRemovePhoto(true);
                }}
              >
                הסרת התמונה
              </button>
            )}
          </div>
          <p className="hint" id="cbi-photo-hint">
            התמונה מוקטנת בטלפון לפני ההעלאה (עד 320 פיקסלים), ורק מי שרשאי לראות את הפריט יראה אותה.
          </p>
        </div>
      </div>
    </Modal>
  );
}
