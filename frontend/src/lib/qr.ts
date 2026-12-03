// שלב 89: ספריית ה-QR (כ-25KB) נטענת רק כשבאמת יוצרים קוד, ולא עם כל עמוד שיש בו כפתור שיתוף.
type Opts = { width?: number; margin?: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H"; color?: { dark?: string; light?: string } };
export async function qrDataUrl(text: string, opts: Opts = {}): Promise<string> {
  const { default: QR } = await import("qrcode");
  return QR.toDataURL(text, opts);
}
