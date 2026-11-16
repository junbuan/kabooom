// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSteps } from '../../scripts/vercel-build.mjs';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const example = readFileSync('.env.example', 'utf8');
const readme = readFileSync('README.md', 'utf8');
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
  it('the README says preview builds leave the database alone', () => expect(readme).toContain('Preview deployments'));
  it('declares the Node version', () => expect(json('package.json').engines.node).toBe('>=22.23.4'));
  it.each(names)('%s is in .env.example and explained in the README', name => {
    expect(example).toContain(name);
    expect(readme).toContain(name);
  });
  it('the README gives the Google redirect address', () => expect(readme).toContain('/api/auth/callback/google'));
  it('the README tells the owner how to get a Gemini key', () => expect(readme).toContain('Google AI Studio'));
});
