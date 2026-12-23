/**
 * Reads a setting. A deployed site and the tests have settings in the process environment;
 * `astro dev` loads `.env` into `import.meta.env` instead, so that is the fallback.
 * An empty value counts as missing.
 */
export function env(name: string): string | undefined {
  const value = process.env[name] ?? (import.meta.env as Record<string, string | undefined> | undefined)?.[name];
  return value === undefined || value === '' ? undefined : value;
}

/** The addresses a preview answers at: its own, and its branch's, which pull requests link to. None on the live site. */
export function previewAddresses(): string[] {
  if (env('VERCEL_ENV') !== 'preview') return [];
  return [env('VERCEL_URL'), env('VERCEL_BRANCH_URL')].flatMap(host => (host ? [`https://${host}`] : []));
}

/**
 * The site's public address without a trailing slash, for building links on it: BETTER_AUTH_URL. Every preview has a new
 * address, so one that isn't given that setting uses its own.
 */
export function siteUrl(): string {
  return (env('BETTER_AUTH_URL') ?? previewAddresses()[0] ?? requireEnv('BETTER_AUTH_URL')).replace(/\/+$/, '');
}

/** Like `env`, but a missing setting is an error that names it. */
export function requireEnv(name: string): string {
  const value = env(name);
  if (value === undefined) throw new Error(`Missing environment variable ${name}`);
  return value;
}
