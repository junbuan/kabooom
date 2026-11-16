// Vercel's build command (see vercel.json). Vercel builds a preview of every pushed branch, so only
// the live site's build (VERCEL_ENV=production) updates the database's tables: an unreviewed branch
// can never change them. Every build type-checks first, and the live site's tables change last, once
// the build has worked: a build that fails never leaves the running site facing tables it doesn't know.
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * The commands one Vercel build runs, in order.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function buildSteps(env) {
  const steps = ['npm run check', 'npm run build'];
  return env.VERCEL_ENV === 'production' ? [...steps, 'npm run db:migrate'] : steps;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const step of buildSteps(process.env)) {
    console.log(`> ${step}`);
    execSync(step, { stdio: 'inherit' });
  }
}
