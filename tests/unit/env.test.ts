import { describe, it, expect, afterEach } from 'vitest';
import { env, requireEnv } from '../../src/lib/env';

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
