import js from '@eslint/js';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

// Errors are likely bugs and fail CI. Warnings are worth a look but don't block anything.
export default defineConfig([
  globalIgnores(['storage/', '.work/', '**/venv/']),
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-irregular-whitespace': ['error', { skipComments: true, skipRegExps: true, skipTemplates: true }],
      'no-useless-assignment': 'off', // `let x = null` before a try or an if/else chain is fine
    },
  },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
  // the editor runs this code in the browser too
  { files: ['shared/**'], languageOptions: { globals: globals.browser } },
]);
