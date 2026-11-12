import { defineConfig } from 'drizzle-kit';

// A local run reads DATABASE_URL from .env; on Vercel it is already in the environment.
try {
  process.loadEnvFile();
} catch {
  // No .env file: fine.
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
});
