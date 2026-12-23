// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSteps } from '../../scripts/vercel-build.mjs';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const example = readFileSync('.env.example', 'utf8');
// The deployment steps live in docs/deploying.md; the README links to it.
const guide = readFileSync('docs/deploying.md', 'utf8');
const names = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'MAIL_CAPTURE_DIR', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'RECEIPT_FAKE_TOTAL'];

describe('deployment', () => {
  it('builds on Vercel through the build script', () =>
    expect(json('vercel.json').buildCommand).toBe('node scripts/vercel-build.mjs'));
  // Vercel builds a preview of every pushed branch. Migrating there would change the live database's
  // tables before the branch is reviewed, so only the live site's build migrates. Every build type-checks first,
  // and the live site migrates last, so a build that fails never leaves the old code facing new tables.
  it('type-checks every build, and migrates only the live site, after it has built', () => {
    expect(buildSteps({ VERCEL_ENV: 'production' })).toEqual(['npm run check', 'npm run build', 'npm run db:migrate']);
    expect(buildSteps({ VERCEL_ENV: 'preview' })).toEqual(['npm run check', 'npm run build']);
    expect(buildSteps({ VERCEL_ENV: 'development' })).toEqual(['npm run check', 'npm run build']);
    expect(buildSteps({})).toEqual(['npm run check', 'npm run build']);
  });
  // Set by Vercel on every reply, so a picture, the offline page and a redirect have them too, not only what the pages send.
  it('sends the headers that keep other sites from framing the site, or learning a link with a token in it', () => {
    const [rule, ...others] = json('vercel.json').headers;
    expect(others).toEqual([]);
    expect(rule.source).toBe('/(.*)');
    expect(Object.fromEntries(rule.headers.map((header: { key: string; value: string }) => [header.key, header.value]))).toEqual({
      'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      // Not "no-referrer": a plain form post would then name no origin, and Astro's origin check refuses those.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
  });
  it('the deploy guide says preview builds leave the database alone', () => expect(guide).toContain('Preview deployments'));
  it('declares the Node version', () => expect(json('package.json').engines.node).toBe('>=22.23.4'));
  it.each(names)('%s is in .env.example and explained in the deploy guide', name => {
    expect(example).toContain(name);
    expect(guide).toContain(name);
  });
  it('the deploy guide gives the Google redirect address', () => expect(guide).toContain('/api/auth/callback/google'));
  it('the deploy guide tells the owner how to get a Gemini key', () => expect(guide).toContain('Google AI Studio'));
});
