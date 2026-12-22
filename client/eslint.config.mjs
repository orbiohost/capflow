import js from '@eslint/js';
import next from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

// Errors are likely bugs and fail CI. Warnings are worth a look but don't block anything.
export default defineConfig([
  globalIgnores(['.next/', 'out/', 'public/mediapipe/']),
  js.configs.recommended,
  next.configs['core-web-vitals'],
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^(_|React$)', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-irregular-whitespace': ['error', { skipComments: true, skipRegExps: true, skipTemplates: true }],
      'no-useless-assignment': 'off', // `let x = null` before a try or an if/else chain is fine
      '@next/next/no-assign-module-variable': 'off', // `module` is a WebGPU shader module here
      // thumbnails here are blob: / data: URLs or private files behind the login, which next/image can't optimize
      '@next/next/no-img-element': 'off',
      '@next/next/no-page-custom-font': 'off', // about pages/_document.js; this is the App Router
    },
  },
  { files: ['public/sw.js'], languageOptions: { globals: globals.serviceworker } },
]);
