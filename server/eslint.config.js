import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'coverage/', 'src/generated/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-eval': 'error',
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_|^(req|res|next|reject|err)$', varsIgnorePattern: '^_' },
      ],
    },
  },
  // Module boundary (ADR-023): the public catalog and the admin catalog never import each other.
  // Shared code goes in src/shared/. test/module-boundaries.test.js repeats this check (it also sees import()).
  {
    files: ['src/modules/catalog/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/catalog-admin', '**/catalog-admin/**'],
              message:
                'catalog (public) must not import catalog-admin. Move shared code to src/shared/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/modules/catalog-admin/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/modules/catalog', '**/modules/catalog/**', '../catalog', '../catalog/**'],
              message:
                'catalog-admin must not import catalog (public). Move shared code to src/shared/.',
            },
          ],
        },
      ],
    },
  },
  prettier,
];
