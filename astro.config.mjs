// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';

/**
 * Packs the libraries into the built server. Left in node_modules they are hundreds of small files, and a server that is just starting
 * has to find and read every one before it can answer whoever woke it up.
 *
 * Three stay outside. sharp is partly a program made for the computer it runs on, which can't be packed. The email library and the one
 * that reads receipts are only loaded when they are needed, so packing them would gain nothing, and the tests stand something else in
 * for both, so nobody would notice if packing broke them.
 *
 * Only a build does this. The tests and `npm run dev` read this file too, and load the libraries from node_modules as usual.
 * @type {import('astro').AstroIntegration}
 */
const packLibraries = {
  name: 'pack-libraries',
  hooks: {
    'astro:config:setup': ({ command, updateConfig }) => {
      if (command === 'build') updateConfig({ vite: { ssr: { noExternal: true, external: ['sharp', 'nodemailer', '@google/genai'] } } });
    },
  },
};

export default defineConfig({
  site: process.env.BETTER_AUTH_URL || undefined,
  // Every page depends on who is signed in, so nothing is pre-rendered.
  output: 'server',
  // Links are fetched when they are opened, not when a pointer passes over them, which is what <ClientRouter /> asks for unless told
  // otherwise. No page is ever stored, because it shows who owes what, so an early copy was thrown away and the page was made again.
  prefetch: false,
  // Vercel sets VERCEL during its builds. Everywhere else (local runs, browser tests) uses a plain Node server.
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  integrations: [packLibraries],
  // Actions refuse bodies over 1 MB by default. Photos may be up to 1.5 MiB, and a form whose body is refused
  // can't be read back, so the limit sits well above that: a bigger picture (sent without JavaScript, which
  // would shrink it) is refused beside its field and the rest of the form keeps what was typed. It stays under
  // the 4.5 MB a Vercel function accepts; past this limit the form comes back as saved.
  security: { checkOrigin: true, actionBodySizeLimit: 4 * 1024 * 1024 },
});
