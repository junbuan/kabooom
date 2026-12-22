import { test, expect } from '@playwright/test';
import { BASE_URL } from './e2e-env.mjs';

const noFollow = { maxRedirects: 0 };

test('a signed-out visitor is redirected from a private page', async ({ request }) => {
  const res = await request.get('/account', noFollow);
  expect(res.status()).toBe(302);
  expect(res.headers().location).toBe('/signin?next=%2Faccount');
});

test('a form post without a session is redirected with 303', async ({ request }) => {
  const res = await request.post('/account?_action=account.updateName', { ...noFollow, form: { name: 'x' }, headers: { origin: BASE_URL } });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toBe('/signin?next=%2Faccount');
});

test('a form post from another site is refused', async ({ request }) => {
  const res = await request.post('/account?_action=account.updateName', { ...noFollow, form: { name: 'x' }, headers: { origin: 'https://evil.example' } });
  expect(res.status()).toBe(403);
});

test('only the landing page may be indexed', async ({ request }) => {
  expect((await request.get('/')).headers()['x-robots-tag']).toBeUndefined();
  expect((await request.get('/account', noFollow)).headers()['x-robots-tag']).toBe('noindex');
});

test('the sign-in endpoints answer through the database', async ({ request }) => {
  const res = await request.get('/api/auth/get-session');
  expect(res.status()).toBe(200);
  expect(await res.json()).toBeNull();
});
