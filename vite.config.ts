import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  BUILD_OUTPUT_DIRECTORY,
  resolveAppMode,
  type AppMode,
} from './src/bootstrap/appMode.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function appModePlugin(mode: AppMode): Plugin {
  const entryFile = path.resolve(
    rootDir,
    mode === 'preview-fixtures'
      ? 'src/preview/previewMain.tsx'
      : 'src/production/productionMain.tsx',
  );
  const legacyMain = path.resolve(rootDir, 'src/main.tsx');

  return {
    name: 'ischool-app-mode-entry',
    enforce: 'pre',
    config() {
      return {
        define: {
          __ISCHOOL_APP_MODE__: JSON.stringify(mode),
          'import.meta.env.VITE_APP_MODE': JSON.stringify(mode),
        },
        build: {
          // Application mode selects the entrypoint only — never the publish folder.
          outDir: BUILD_OUTPUT_DIRECTORY,
          emptyOutDir: true,
        },
        resolve: {
          alias: [
            {
              find: /^\/src\/main\.tsx$/,
              replacement: entryFile,
            },
            {
              find: legacyMain,
              replacement: entryFile,
            },
          ],
        },
      };
    },
    resolveId(source) {
      if (
        source === '/src/main.tsx' ||
        source === legacyMain ||
        source.replace(/\\/g, '/').endsWith('/src/main.tsx')
      ) {
        return entryFile;
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const merged = {
    VITE_APP_MODE: process.env.VITE_APP_MODE ?? env.VITE_APP_MODE,
    VERCEL_ENV: process.env.VERCEL_ENV ?? env.VERCEL_ENV,
    VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY,
  };

  const appMode = resolveAppMode(merged);

  return {
    plugins: [react(), tailwindcss(), appModePlugin(appMode)],
  };
});
