import type { APIRoute } from 'astro';
import { getAuth } from '../../../lib/auth';
import { handleAuthRequest } from '../../../lib/auth/handle';
import { getDb } from '../../../lib/db/client';

// Every sign-in endpoint (/api/auth/...) is served by the sign-in library through Kabooom's wrapper.
export const ALL: APIRoute = ({ request }) => handleAuthRequest({ auth: getAuth(), db: getDb() }, request);
