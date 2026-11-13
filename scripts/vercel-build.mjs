// Vercel's build command (see vercel.json). Vercel builds a preview of every pushed branch, so only
// the live site's build (VERCEL_ENV=production) updates the database's tables: an unreviewed branch
// can never change them.
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * The commands one Vercel build runs, in order.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function buildSteps(env) {
  return env.VERCEL_ENV === 'production' ? ['npm run db:migrate', 'npm run build'] : ['npm run build'];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const step of buildSteps(process.env)) {
    console.log(`> ${step}`);
    execSync(step, { stdio: 'inherit' });
  }
}
