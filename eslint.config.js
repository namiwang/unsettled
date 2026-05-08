import js from "@eslint/js";
import tseslint from "typescript-eslint";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "vendor/**",
      "coverage/**",
      "reports/**",
      "**/*.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        window: "readonly",
        document: "readonly",
        console: "readonly",
        process: "readonly",
        globalThis: "readonly",
        self: "readonly",
        Worker: "readonly",
        MessageChannel: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        fetch: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        requestAnimationFrame: "readonly",
        cancelAnimationFrame: "readonly",
        performance: "readonly",
        crypto: "readonly",
        HTMLElement: "readonly",
      },
    },
    plugins: {
      react,
      "react-hooks": reactHooks,
      "simple-import-sort": simpleImportSort,
    },
    settings: {
      react: { version: "detect" },
    },
    rules: {
      "react/jsx-uses-react": "off",
      "react/react-in-jsx-scope": "off",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",

      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",

      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "no-console": ["warn", { allow: ["warn", "error", "info"] }],
    },
  },
  // Determinism guard — no wall-clock or Math.random in sim paths.
  // See notes/tech/runtime/seeded-rng.md (lint policy).
  {
    files: [
      "src/runtime/**/*.{ts,tsx}",
      "src/engine/rng/**/*.ts",
      "src/engine/ecs/**/*.ts",
      "src/engine/snapshot/**/*.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.name='Math'][property.name='random']",
          message:
            "Math.random is forbidden in sim paths — use the seeded RNG (engine/rng).",
        },
        {
          selector:
            "MemberExpression[object.name='Date'][property.name='now']",
          message:
            "Date.now is forbidden in sim paths — read time only via engine/clock.",
        },
        {
          selector:
            "MemberExpression[object.name='performance'][property.name='now']",
          message:
            "performance.now is forbidden in sim paths — read time only via engine/clock.",
        },
      ],
    },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
    },
  },
  // Hardcoded-string gate: reject multi-word JSX text in UI source files.
  // Single-word JSXText (e.g. "Save", "Load") is tolerated; multi-word text
  // is a reliable proxy for untranslated UI copy. Use t() from src/i18n.
  // Exempt with {/* eslint-disable-next-line no-restricted-syntax -- reason */}
  // for intentional technical/debug inspector labels.
  {
    files: ["src/ui/**/*.{ts,tsx}"],
    ignores: ["src/ui/debug/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXText[value=/\\w+ \\w+/]",
          message:
            "Hardcoded multi-word UI text in src/ui — use t() from src/i18n instead. Exempt technical strings with eslint-disable-next-line.",
        },
      ],
    },
  },
  prettier,
);
