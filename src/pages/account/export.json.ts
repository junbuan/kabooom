import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db/client';
import { exportMyData } from '../../lib/my-data';

/**
 * Everything Kabooom keeps about the signed-in person, as a file (see lib/my-data.ts). Only their own: it reads the account the
 * session belongs to and takes no address or id from the request. It only reads, so being fetched ahead of time changes nothing.
 */
export const GET: APIRoute = async ({ locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const data = await exportMyData(getDb(), user);
  return new Response(`${JSON.stringify(data, null, 2)}\n`, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="kabooom-my-data.json"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
