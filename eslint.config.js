// ESLint setup for the extension and the test driver (npm run lint).

import js from '@eslint/js';

// Globals GJS and GNOME Shell provide.
const gjsGlobals = {
    global: 'readonly',
    log: 'readonly',
    logError: 'readonly',
    print: 'readonly',
    printerr: 'readonly',
    console: 'readonly',
    TextDecoder: 'readonly',
    TextEncoder: 'readonly',
};

export default [
    {ignores: ['node_modules/']},
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: gjsGlobals,
        },
        rules: {
            'no-unused-vars': ['error', {argsIgnorePattern: '^_'}],
            'prefer-const': 'error',
            'no-var': 'error',
            'eqeqeq': 'error',
            'max-len': ['error', {code: 100, ignoreStrings: true, ignoreTemplateLiterals: true}],
        },
    },
];
