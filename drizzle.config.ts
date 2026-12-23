import { defineConfig } from 'drizzle-kit';
import { withCheckedSsl } from './src/lib/db/url';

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
  dbCredentials: { url: withCheckedSsl(process.env.DATABASE_URL ?? '') },
});
