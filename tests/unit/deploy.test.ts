// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const example = readFileSync('.env.example', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const names = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'MAIL_CAPTURE_DIR'];

describe('deployment', () => {
  it('migrates the database before every Vercel build', () =>
    expect(json('vercel.json').buildCommand).toBe('npm run db:migrate && npm run build'));
  it('declares the Node version', () => expect(json('package.json').engines.node).toBe('>=22.23.4'));
  it.each(names)('%s is in .env.example and explained in the README', name => {
    expect(example).toContain(name);
    expect(readme).toContain(name);
  });
  it('the README gives the Google redirect address', () => expect(readme).toContain('/api/auth/callback/google'));
});
