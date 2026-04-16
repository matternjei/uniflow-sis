// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from "eslint-plugin-storybook";

import js from "@eslint/js";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import reactPlugin from "eslint-plugin-react";
import reactHooksPlugin from "eslint-plugin-react-hooks";

export default [js.configs.recommended, {
  files: ["**/*.{ts,tsx}"],
  languageOptions: {
    parser: tsParser,
    parserOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      ecmaFeatures: { jsx: true },
    },
    globals: {
      window: "readonly",
      document: "readonly",
      navigator: "readonly",
      console: "readonly",
      setTimeout: "readonly",
      clearTimeout: "readonly",
      setInterval: "readonly",
      clearInterval: "readonly",
      fetch: "readonly",
      localStorage: "readonly",
      FileReader: "readonly",
      Blob: "readonly",
      URL: "readonly",
      HTMLInputElement: "readonly",
      HTMLTextAreaElement: "readonly",
      HTMLSelectElement: "readonly",
      HTMLElement: "readonly",
      HTMLAnchorElement: "readonly",
      HTMLDivElement: "readonly",
      Event: "readonly",
      KeyboardEvent: "readonly",
      MouseEvent: "readonly",
      FormData: "readonly",
      File: "readonly",
      Response: "readonly",
      Request: "readonly",
      Headers: "readonly",
      AbortController: "readonly",
      MutationObserver: "readonly",
      IntersectionObserver: "readonly",
      ResizeObserver: "readonly",
      crypto: "readonly",
      performance: "readonly",
      requestAnimationFrame: "readonly",
      cancelAnimationFrame: "readonly",
      alert: "readonly",
      confirm: "readonly",
      prompt: "readonly",
      structuredClone: "readonly",
      PublicKeyCredential: "readonly",
      Buffer: "readonly",
      process: "readonly",
    },
  },
  plugins: {
    "@typescript-eslint": tsPlugin,
    react: reactPlugin,
    "react-hooks": reactHooksPlugin,
  },
  rules: {
    // TypeScript
    "@typescript-eslint/no-explicit-any": "warn",
    "@typescript-eslint/no-unused-vars": [
      "warn",
      { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
    ],
    "no-unused-vars": "off", // defer to TS rule

    // React
    "react/react-in-jsx-scope": "off",
    "react/prop-types": "off",

    // React Hooks
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",

    // General
    "no-console": ["warn", { allow: ["warn", "error"] }],
    "no-debugger": "error",
  },
  settings: {
    react: { version: "detect" },
  },
}, {
  ignores: [
    "dist/**",
    "node_modules/**",
    "functions/**",
    "backend/**",
    "*.config.js",
    "*.config.ts",
  ],
}, ...storybook.configs["flat/recommended"]];
