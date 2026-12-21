import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// Hot paths: forward/inverse methods and functions or methods named *Kernel.
const HOT_PATH =
  ':matches(MethodDefinition[key.name=/^(forward|inverse)$|Kernel$/], FunctionDeclaration[id.name=/Kernel$/])';

export default defineConfig(
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  tseslint.configs.strict,
  prettier,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'fft.js',
                'fft.js/*',
                'kissfft-wasm',
                'kissfft-wasm/*',
                'fft-js',
                'fftw-js',
                'kissfft-js',
                'ndarray-fft',
                'fourier-transform',
                'dsp.js',
              ],
              message: 'FFT libraries are for benchmarks only: import them from src/bench/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/bench/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['src/fft/**/*.ts'],
    rules: {
      // noUncheckedIndexedAccess types every typed-array read as number | undefined; indices here are loop-bounded.
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector: `${HOT_PATH} :matches(NewExpression, ArrayExpression, ObjectExpression)`,
          message: 'forward/inverse must not allocate: precompute buffers in the plan constructor.',
        },
      ],
    },
  },
);
