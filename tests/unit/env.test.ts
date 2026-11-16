import { describe, it, expect, afterEach } from 'vitest';
import { env, requireEnv, siteUrl } from '../../src/lib/env';

afterEach(() => { delete process.env.KABOOM_TEST_VALUE; });

describe('env', () => {
  it('reads a value from the process environment', () => {
    process.env.KABOOM_TEST_VALUE = 'yes';
    expect(env('KABOOM_TEST_VALUE')).toBe('yes');
  });
  it('treats an empty value as missing', () => {
    process.env.KABOOM_TEST_VALUE = '';
    expect(env('KABOOM_TEST_VALUE')).toBeUndefined();
  });
  it('requireEnv names the missing variable', () => {
    expect(() => requireEnv('KABOOM_TEST_VALUE')).toThrow('Missing environment variable KABOOM_TEST_VALUE');
  });
});

describe('siteUrl', () => {
  const saved = process.env.BETTER_AUTH_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = saved;
  });

  it('is the site address without a trailing slash, so links built on it never have two', () => {
    process.env.BETTER_AUTH_URL = 'https://kaboom.example//';
    expect(siteUrl()).toBe('https://kaboom.example');
    process.env.BETTER_AUTH_URL = 'https://kaboom.example';
    expect(siteUrl()).toBe('https://kaboom.example');
  });
});
