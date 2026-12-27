// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: process.env.BETTER_AUTH_URL || undefined,
  // Every page depends on who is signed in, so nothing is pre-rendered.
  output: 'server',
  // Links are fetched when they are opened, not when a pointer passes over them, which is what <ClientRouter /> asks for unless told
  // otherwise. No page is ever stored, because it shows who owes what, so an early copy was thrown away and the page was made again.
  prefetch: false,
  // Vercel sets VERCEL during its builds. Everywhere else (local runs, browser tests) uses a plain Node server.
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  // Actions refuse bodies over 1 MB by default. Photos may be up to 1.5 MiB, and a form whose body is refused
  // can't be read back, so the limit sits well above that: a bigger picture (sent without JavaScript, which
  // would shrink it) is refused beside its field and the rest of the form keeps what was typed. It stays under
  // the 4.5 MB a Vercel function accepts; past this limit the form comes back as saved.
  security: { checkOrigin: true, actionBodySizeLimit: 4 * 1024 * 1024 },
});
