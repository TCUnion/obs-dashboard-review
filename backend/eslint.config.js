import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

// Flat config. Lint is advisory here — the noisiest stylistic rules are relaxed so
// it flags real problems (unused code, obvious mistakes) without drowning them.
export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "*.config.js"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  }
);
