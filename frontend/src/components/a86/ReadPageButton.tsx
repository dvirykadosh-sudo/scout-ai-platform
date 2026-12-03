"use client";

// שלב 86: כפתור "הקראת העמוד" (אותה פעולה כמו Alt+Shift+R)
import { useState } from "react";
import { announce, readPage } from "@/lib/a86";

export function ReadPageButton() {
  const [on, setOn] = useState(false);
  return (
    <p>
      <button
        type="button"
        className="btn"
        aria-pressed={on}
        onClick={() => {
          const r = readPage();
          setOn(r === "started");
          if (r === "unsupported") announce("הדפדפן הזה לא תומך בהקראה.");
        }}
      >
        {on ? "עצירת ההקראה" : "הקראת העמוד בקול"}
      </button>{" "}
      <span className="hint">או Alt+Shift+R בכל עמוד.</span>
    </p>
  );
}
