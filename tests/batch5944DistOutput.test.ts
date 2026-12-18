import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  BUILD_OUTPUT_DIRECTORY,
  entryModuleForMode,
  resolveAppMode,
} from '../src/bootstrap/appMode.ts';

describe('batch 5.9.4.4 stable dist output directory', () => {
  test('BUILD_OUTPUT_DIRECTORY is always dist', () => {
    assert.equal(BUILD_OUTPUT_DIRECTORY, 'dist');
  });

  test('vite config pins outDir to BUILD_OUTPUT_DIRECTORY (not mode-specific folders)', () => {
    const body = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    assert.match(body, /outDir:\s*BUILD_OUTPUT_DIRECTORY/);
    assert.doesNotMatch(body, /dist-preview|dist-production/);
    assert.match(body, /BUILD_OUTPUT_DIRECTORY/);
  });

  test('application mode still selects isolated entrypoints independently of outDir', () => {
    assert.equal(entryModuleForMode('preview-fixtures'), '/src/preview/previewMain.tsx');
    assert.equal(entryModuleForMode('production'), '/src/production/productionMain.tsx');
    assert.equal(
      resolveAppMode({ VERCEL_ENV: 'preview', VITE_APP_MODE: 'preview-fixtures' }),
      'preview-fixtures',
    );
    assert.equal(
      resolveAppMode({
        VERCEL_ENV: 'production',
        VITE_APP_MODE: 'production',
        VITE_SUPABASE_URL: 'https://example.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'x'.repeat(40),
      }),
      'production',
    );
  });

  test('preview source graph remains free of supabase imports', () => {
    const body = readFileSync(new URL('../src/preview/previewMain.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(body, /supabase|createClient|useAuth|useBoardStore/);
  });

  test('production entry retains App.tsx load', () => {
    const body = readFileSync(new URL('../src/production/productionMain.tsx', import.meta.url), 'utf8');
    assert.match(body, /from '\.\.\/App\.tsx'/);
  });

  test('package preview script serves dist', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    assert.equal(pkg.scripts.build, 'tsc -b && vite build');
    assert.match(pkg.scripts['preview:dist'], /--outDir dist\b/);
    assert.doesNotMatch(pkg.scripts['preview:dist'], /dist-preview|dist-production/);
  });
});
