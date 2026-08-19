// IMPORTANT — run vitest from THIS directory (src/specai), never from the
// repo root or a parent directory.
//
// Why: the fork root contains src/pi/ — the inlined upstream Pi SDK source
// (packages/{agent,ai,coding-agent,tui}) with its own ~254 test files and no
// installed deps here. `npx vitest run` from the fork root (or above) has no
// config, so vitest falls back to the default test glob (star-star slash
// star.test.ts), sweeps in every src/pi test, and reports hundreds of false
// alarms (missing node_modules, ESM URL errors, upstream e2e needing real
// provider keys). src/pi is upstream code, not part of the Employee #1 gate.
//
// The `include` lists below scope the run to tests/unit|integration|regression
// (node), tests/unit dom tests (jsdom), and tests/eval. Run:
//   cd src/specai && npm run test          # or: npx vitest run
// Pre-existing unrelated failure in the scoped run:
//   tests/unit/renderer/utils/thinkTagFilter.test.ts (0 test load failure)
import { defineConfig } from 'vitest/config';
import path from 'path';

const aliases = {
  '@/': path.resolve(__dirname, './packages/desktop/src') + '/',
  '@process/': path.resolve(__dirname, './packages/desktop/src/process') + '/',
  '@test-util/': path.resolve(__dirname, './packages/desktop/src/test-util') + '/',
  '@renderer/': path.resolve(__dirname, './packages/desktop/src/renderer') + '/',
  '@worker/': path.resolve(__dirname, './packages/desktop/src/process/worker') + '/',
  '@mcp/models/': path.resolve(__dirname, './packages/desktop/src/common/models') + '/',
  '@mcp/types/': path.resolve(__dirname, './packages/desktop/src/common') + '/',
  '@mcp/': path.resolve(__dirname, './packages/desktop/src/common') + '/',
  // Workaround for bun ESM package resolution issue on Windows:
  // @earendil-works packages use "type": "module" + "exports" field which
  // vitest/bun cannot resolve in some environments. Point directly to dist.
  '@earendil-works/pi-coding-agent': path.resolve(__dirname, './node_modules/@earendil-works/pi-coding-agent/dist/index.js'),
  '@earendil-works/pi-ai': path.resolve(__dirname, './node_modules/@earendil-works/pi-ai/dist/index.js'),
};

export default defineConfig({
  resolve: {
    alias: aliases,
  },
  test: {
    globals: true,
    testTimeout: 10000,
    env: {
      // Pi SDK reads package.json at module load. On Windows/vitest,
      // import.meta.url resolves incorrectly — force the correct path.
      PI_PACKAGE_DIR: path.resolve(__dirname, './node_modules/@earendil-works/pi-coding-agent'),
    },
    // Use projects to run different environments (Vitest 4+)
    projects: [
      // Node environment tests (existing tests)
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'tests/unit/**/*.test.ts',
            'tests/unit/**/test_*.ts',
            'tests/integration/**/*.test.ts',
            'tests/regression/**/*.test.ts',
          ],
          exclude: ['tests/unit/**/*.dom.test.ts', 'tests/unit/**/*.dom.test.tsx'],
          setupFiles: ['./tests/vitest.setup.ts'],
        },
      },
      // jsdom environment tests (React component/hook tests)
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['tests/unit/**/*.dom.test.ts', 'tests/unit/**/*.dom.test.tsx'],
          setupFiles: ['./tests/vitest.dom.setup.ts'],
          // Heavy renderer modules (Preview panel etc.) take far longer to
          // import under full-suite parallel load than the 10s global default;
          // the per-test `it(..., 60000)` overrides are not reliably honored in
          // the projects setup, so raise the project-level timeout.
          testTimeout: 60000,
        },
      },
      // Eval project — agent capability tests (run manually or on PR merge)
      {
        extends: true,
        test: {
          name: 'eval',
          environment: 'node',
          include: ['tests/eval/**/*.test.ts'],
          setupFiles: [],
          testTimeout: 120000,
          pool: 'forks',
        },
      },
    ],
    benchmark: {
      include: ['tests/bench/**/*.bench.ts'],
      outputFile: './bench-results.json',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'html', 'lcov'],
      reportsDirectory: './coverage',
      // Cover ALL source code by default — new files are automatically included.
      // Only exclude files that genuinely cannot be unit-tested (entry points,
      // type-only files, static assets, etc.).
      include: ['packages/desktop/src/**/*.{ts,tsx}'],
      exclude: [
        // Type declaration files (no runtime code)
        'packages/**/src/**/*.d.ts',

        // Electron entry points (require Electron runtime)
        'packages/desktop/src/index.ts',
        'packages/desktop/src/preload.ts',

        // Shims / polyfills
        'packages/desktop/src/common/utils/shims/**',

        // Pure type / constant files
        'packages/desktop/src/common/types/**',

        // Static assets and i18n JSON (no logic)
        'packages/desktop/src/renderer/**/*.json',
        'packages/desktop/src/renderer/**/*.svg',
        'packages/desktop/src/renderer/**/*.css',

        // i18n config (JSON-only)
        'packages/desktop/src/common/config/i18n-config.json',
      ],
      // Thresholds apply to the included file set.
      // Started low (15-16%) and ratcheted up weekly.
      thresholds: {
        statements: 14,
        branches: 11,
        functions: 12,
        lines: 15,
      },
    },
  },
});
