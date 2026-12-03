/** משגר חגיגה (קונפטי) מכל מקום באתר. מאזין: DesignFX. */
export function celebrate() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("maoz-celebrate"));
}
