"use client";

import { Modal } from "../ui";

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  run: () => void | Promise<void>;
}

/** אישור מפורש לפני פעולה שעוקפת הגנה (תאריך חסום, התנגשות) או מוחקת. */
export function Confirm({ state, onClose }: { state: ConfirmState | null; onClose: () => void }) {
  return (
    <Modal
      open={!!state}
      onClose={onClose}
      title={state?.title ?? ""}
      footer={
        <>
          <button
            type="button"
            className={`btn ${state?.danger ? "btn-danger" : "btn-primary"}`}
            onClick={async () => {
              const s = state;
              onClose();
              await s?.run();
            }}
          >
            {state?.confirmLabel}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
        </>
      }
    >
      <p>{state?.message}</p>
    </Modal>
  );
}
