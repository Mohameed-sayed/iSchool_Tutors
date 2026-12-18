import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  AppModeError,
  assertProductionSupabaseConfig,
  entryModuleForMode,
  resolveAppMode,
} from '../src/bootstrap/appMode.ts';
import {
  applyPreviewSchoolModeSave,
  createInitialPreviewBoard,
  draftFromSchool,
  validatePreviewDraft,
} from '../src/preview/previewProvider.ts';
import { buildPreviewFixtureBoard } from '../src/preview/previewData.ts';

describe('batch 5.9.4.2 application mode selection', () => {
  test('Vercel preview requires preview-fixtures', () => {
    assert.equal(
      resolveAppMode({ VERCEL_ENV: 'preview', VITE_APP_MODE: 'preview-fixtures' }),
      'preview-fixtures',
    );
    assert.throws(
      () => resolveAppMode({ VERCEL_ENV: 'preview', VITE_APP_MODE: 'production' }),
      AppModeError,
    );
    assert.throws(() => resolveAppMode({ VERCEL_ENV: 'preview' }), AppModeError);
  });

  test('Vercel production requires production + supabase public config', () => {
    assert.throws(() => resolveAppMode({ VERCEL_ENV: 'production', VITE_APP_MODE: 'production' }), AppModeError);
    assert.throws(
      () => resolveAppMode({ VERCEL_ENV: 'production', VITE_APP_MODE: 'preview-fixtures' }),
      AppModeError,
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

  test('local defaults and unsupported modes', () => {
    assert.equal(resolveAppMode({}), 'preview-fixtures');
    assert.equal(
      resolveAppMode({
        VITE_SUPABASE_URL: 'https://example.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'x'.repeat(40),
      }),
      'production',
    );
    assert.throws(() => resolveAppMode({ VITE_APP_MODE: 'staging' }), AppModeError);
    assert.equal(entryModuleForMode('preview-fixtures'), '/src/preview/previewMain.tsx');
    assert.equal(entryModuleForMode('production'), '/src/production/productionMain.tsx');
  });

  test('production supabase config validation rejects placeholders', () => {
    assert.throws(
      () =>
        assertProductionSupabaseConfig({
          VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
          VITE_SUPABASE_ANON_KEY: 'x'.repeat(40),
        }),
      AppModeError,
    );
  });
});

describe('batch 5.9.4.2 preview fixtures', () => {
  test('fixture schools cover NULL / Online / Offline / Both with bounded periods', () => {
    const board = buildPreviewFixtureBoard();
    const byId = Object.fromEntries(board.schools.map((s) => [s.id, s]));
    assert.equal(byId['PREVIEW-SCHOOL-UNCONFIGURED']?.supportedModes, undefined);
    assert.deepEqual(byId['PREVIEW-SCHOOL-ONLINE']?.supportedModes, ['Online']);
    assert.deepEqual(byId['PREVIEW-SCHOOL-OFFLINE']?.supportedModes, ['Offline']);
    assert.deepEqual(byId['PREVIEW-SCHOOL-BOTH']?.supportedModes, ['Online', 'Offline']);
    for (const school of board.schools) {
      for (const period of school.modePeriods ?? []) {
        assert.ok(period.endsOn, 'endsOn required');
        assert.match(period.startsOn, /^\d{4}-\d{2}-\d{2}$/);
        assert.match(period.endsOn, /^\d{4}-\d{2}-\d{2}$/);
      }
    }
    assert.ok((byId['PREVIEW-SCHOOL-ONLINE']?.modePeriods?.length ?? 0) >= 2);
    assert.ok((byId['PREVIEW-SCHOOL-UNCONFIGURED']?.modePeriods?.length ?? 0) === 0);
  });

  test('in-memory save, OCC simulation, and reset semantics', () => {
    const board = createInitialPreviewBoard();
    const school = board.schools.find((s) => s.id === 'PREVIEW-SCHOOL-ONLINE')!;
    const draft = draftFromSchool(school);
    draft.supportedModes = ['Online'];
    draft.periods = [
      {
        id: 'PREVIEW-SMP-TMP',
        mode: 'Online',
        startsOn: '2026-04-01',
        endsOn: '2026-04-30',
      },
    ];
    assert.equal(validatePreviewDraft(draft).length, 0);
    const saved = applyPreviewSchoolModeSave(board, draft);
    assert.equal(saved.ok, true);
    if (saved.ok) {
      assert.equal(saved.school.version, (school.version ?? 1) + 1);
      assert.equal(saved.school.modePeriods?.[0]?.id, 'PREVIEW-SMP-TMP');
    }

    const conflictDraft = draftFromSchool(school);
    conflictDraft.simulateConflict = true;
    const conflict = applyPreviewSchoolModeSave(board, conflictDraft);
    assert.equal(conflict.ok, false);
    if (!conflict.ok) assert.equal(conflict.code, 'CONCURRENCY_CONFLICT');

    const reset = createInitialPreviewBoard();
    assert.equal(reset.schools.find((s) => s.id === 'PREVIEW-SCHOOL-ONLINE')?.modePeriods?.[0]?.id, 'PREVIEW-SMP-ONLINE-CURRENT');
  });
});

describe('batch 5.9.4.2 module isolation source contracts', () => {
  test('preview entrypoint graph does not import supabase modules', () => {
    const files = [
      'src/preview/previewMain.tsx',
      'src/preview/PreviewApp.tsx',
      'src/preview/previewData.ts',
      'src/preview/previewProvider.ts',
      'src/preview/PreviewSchoolModePanel.tsx',
      'src/bootstrap/appMode.ts',
    ];
    for (const rel of files) {
      const body = readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
      assert.doesNotMatch(
        body,
        /from\s+['"][^'"]*supabase[^'"]*['"]|from\s+['"]@supabase\/supabase-js['"]|from\s+['"][^'"]*useAuth['"]|from\s+['"][^'"]*useBoardStore['"]|from\s+['"][^'"]*supabaseDb['"]|createClient\s*\(/,
      );
      assert.doesNotMatch(body, /rpcSaveSchoolModeConfig|rpcLoadSchoolModeConfig|rpcSaveTutorWorkforceConfig/);
    }
  });

  test('production entrypoint still loads App (Auth + board)', () => {
    const body = readFileSync(new URL('../src/production/productionMain.tsx', import.meta.url), 'utf8');
    assert.match(body, /from '\.\.\/App\.tsx'/);
  });
});
