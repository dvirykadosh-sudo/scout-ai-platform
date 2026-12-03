// שלב 66 (ממצא 76): בדיקת קוד לשרת. מתמקדת בבאגים אמיתיים (משתנה שלא הוגדר, קוד שלא מגיעים אליו, מפתח כפול),
// ואילו סגנון (אזהרות) לא עוצר כלום. הרצה מהשורש: npm run lint:setup ואז npm run lint
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  js.configs.recommended,
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node } },
    rules: {
      "no-undef": "error",
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-redeclare": "error",
      "no-unused-vars": ["warn", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_" }],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      // תווים מיוחדים מכוונים (רווחים עבריים, ביטויים רגולריים של טקסט חופשי)
      "no-irregular-whitespace": "off",
      "no-useless-escape": "off",
      "no-control-regex": "off",
      "no-misleading-character-class": "off",
      "no-prototype-builtins": "off",
      "no-inner-declarations": "off",
    },
  },
  // שלב 94: הלקוח. כללי React hooks הם השגיאות שחשובות (סדר hooks שבור גורם לקריסה). שאר הסגנון לא עוצר כלום.
  {
    files: ["frontend/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks, "@next/next": { rules: { "no-img-element": { create: () => ({}) } } }, "@typescript-eslint": { rules: { "no-explicit-any": { create: () => ({}) } } } },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    // tsc כבר בודק משתנים וטיפוסים, ולכן כאן רק כללי hooks
    rules: { "no-undef": "off", "no-unused-vars": "off", "no-redeclare": "off", "no-empty": "off", "no-case-declarations": "off", "no-control-regex": "off", "no-irregular-whitespace": "off", "no-useless-escape": "off", "no-prototype-builtins": "off", "no-misleading-character-class": "off", "no-inner-declarations": "off", "no-useless-catch": "off", "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
];
