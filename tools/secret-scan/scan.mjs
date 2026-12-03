// שלב 91: סריקת סודות בקוד, לפני כל קומיט ובבדיקות. מחפש מפתחות אמיתיים שנשכחו בקבצים שנשמרים ב-git:
// מפתחות פרטיים, מפתחות Google/Groq/Anthropic/OpenAI/GitHub/AWS/Stripe/Slack, מפתח VAPID פרטי, ו-JWT_SECRET/SMTP עם ערך.
// שימוש: node tools/secret-scan/scan.mjs   (יוצא עם קוד 1 אם נמצא משהו)
// כהוק לפני קומיט: git config core.hooksPath tools/secret-scan/hooks
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RULES = [
  ["מפתח פרטי", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ["Google API", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Groq", /\bgsk_[A-Za-z0-9]{40,}\b/],
  ["Anthropic", /\bsk-ant-[A-Za-z0-9_-]{30,}\b/],
  ["OpenAI", /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
  ["GitHub", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["AWS", /\bAKIA[0-9A-Z]{16}\b/],
  ["Stripe", /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ["Slack", /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/],
  ["VAPID פרטי", /VAPID_PRIVATE_KEY\s*[=:]\s*["']?[A-Za-z0-9_-]{40,}/],
  ["סוד בסביבה", /\b(?:JWT_SECRET|JWT_SECRET_PREVIOUS|TOTP_KEY|SMTP_PASS|BACKUP_KEY|GITHUB_TOKEN|RENDER_API_KEY)\s*[=:]\s*["']?(?!\$\{|process\.env|<|your|change|example|xxx|test|dev|local)[A-Za-z0-9+/=_-]{16,}/],
];
const SKIP = /(^|\/)(node_modules|\.next[^/]*|dist|build|\.git)\/|\.(png|jpe?g|webp|gif|ico|woff2?|ttf|zip|db|pdf|docx|lock)$|package-lock\.json$|tools\/secret-scan\/(scan\.mjs|allow\.txt)$/;

export function scanText(text, file = "") {
  const out = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (/secret-scan:\s*allow/.test(line)) return; // הסבר מפורש בשורה, למשל דוגמה בתיעוד
    for (const [name, re] of RULES) if (re.test(line)) out.push({ file, line: i + 1, rule: name, preview: line.trim().slice(0, 60).replace(/[A-Za-z0-9_-]{12,}/g, (m) => m.slice(0, 4) + "…") });
  });
  return out;
}

export function scanRepo(root) {
  let files;
  try {
    files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
  } catch {
    files = [];
  }
  const found = [];
  for (const f of files) {
    if (SKIP.test(f)) continue;
    const p = path.join(root, f);
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size > 2_000_000) continue;
    found.push(...scanText(fs.readFileSync(p, "utf8"), f));
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const f = scanRepo(root);
  for (const x of f) console.log(`${x.file}:${x.line}  ${x.rule}  ${x.preview}`);
  console.log(f.length ? `נמצאו ${f.length} סודות אפשריים. הסירו אותם (והחליפו את המפתח), או סמנו "secret-scan: allow" אם זו דוגמה.` : "לא נמצאו סודות.");
  process.exit(f.length ? 1 : 0);
}
