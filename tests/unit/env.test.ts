import { describe, it, expect, afterEach, vi } from 'vitest';
import { env, previewAddresses, requireEnv, siteUrl } from '../../src/lib/env';

afterEach(() => { delete process.env.KABOOOM_TEST_VALUE; });

describe('env', () => {
  it('reads a value from the process environment', () => {
    process.env.KABOOOM_TEST_VALUE = 'yes';
    expect(env('KABOOOM_TEST_VALUE')).toBe('yes');
  });
  it('treats an empty value as missing', () => {
    process.env.KABOOOM_TEST_VALUE = '';
    expect(env('KABOOOM_TEST_VALUE')).toBeUndefined();
  });
  it('requireEnv names the missing variable', () => {
    expect(() => requireEnv('KABOOOM_TEST_VALUE')).toThrow('Missing environment variable KABOOOM_TEST_VALUE');
  });
});

describe('siteUrl', () => {
  const saved = process.env.BETTER_AUTH_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = saved;
  });

  it('is the site address without a trailing slash, so links built on it never have two', () => {
    process.env.BETTER_AUTH_URL = 'https://kabooom.example//';
    expect(siteUrl()).toBe('https://kabooom.example');
    process.env.BETTER_AUTH_URL = 'https://kabooom.example';
    expect(siteUrl()).toBe('https://kabooom.example');
  });

  describe('when it is not set', () => {
    afterEach(() => { vi.unstubAllEnvs(); });

    it("is a preview's own address, which Vercel gives it", () => {
      vi.stubEnv('BETTER_AUTH_URL', '');
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.stubEnv('VERCEL_URL', 'kabooom-1a2b3c.vercel.app');
      expect(siteUrl()).toBe('https://kabooom-1a2b3c.vercel.app');
    });
    it('is an error on the live site, which people know by another address', () => {
      vi.stubEnv('BETTER_AUTH_URL', '');
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VERCEL_URL', 'kabooom-1a2b3c.vercel.app');
      expect(() => siteUrl()).toThrow('Missing environment variable BETTER_AUTH_URL');
    });
  });
});

describe('previewAddresses', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const on = (environment: string) => {
    vi.stubEnv('VERCEL_ENV', environment);
    vi.stubEnv('VERCEL_URL', 'kabooom-1a2b3c.vercel.app');
    vi.stubEnv('VERCEL_BRANCH_URL', 'kabooom-git-new-menu.vercel.app');
  };

  it("are a preview's own and its branch's", () => {
    on('preview');
    expect(previewAddresses()).toEqual(['https://kabooom-1a2b3c.vercel.app', 'https://kabooom-git-new-menu.vercel.app']);
  });
  it('are none on the live site, which has the one address', () => {
    on('production');
    expect(previewAddresses()).toEqual([]);
  });
});
