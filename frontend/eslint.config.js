import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

// Flat config. The react-hooks rules are the real prize here — rules-of-hooks as an
// error, exhaustive-deps as a warning (it has false positives we suppress inline).
// Stylistic TS noise is relaxed so genuine issues stand out.
export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "*.config.js", "*.config.ts", "*.cjs"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  }
);
