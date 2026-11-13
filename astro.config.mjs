// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: process.env.BETTER_AUTH_URL || undefined,
  // Every page depends on who is signed in, so nothing is pre-rendered.
  output: 'server',
  // Vercel sets VERCEL during its builds. Everywhere else (local runs, browser tests) uses a plain Node server.
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  // Actions refuse bodies over 1 MB by default; a bill's receipt photo can be up to 1.5 MiB.
  security: { checkOrigin: true, actionBodySizeLimit: 2 * 1024 * 1024 },
});
