/**
 * Reads a setting. A deployed site and the tests have settings in the process environment;
 * `astro dev` loads `.env` into `import.meta.env` instead, so that is the fallback.
 * An empty value counts as missing.
 */
export function env(name: string): string | undefined {
  const value = process.env[name] ?? (import.meta.env as Record<string, string | undefined> | undefined)?.[name];
  return value === undefined || value === '' ? undefined : value;
}

/** Like `env`, but a missing setting is an error that names it. */
export function requireEnv(name: string): string {
  const value = env(name);
  if (value === undefined) throw new Error(`Missing environment variable ${name}`);
  return value;
}
