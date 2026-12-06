import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createGeminiReader } from '../../src/lib/receipts/gemini';

// Calls Google for real, so it only runs when a key is set: GEMINI_API_KEY=… npx vitest run --project integration tests/integration/gemini-live.test.ts
describe.skipIf(!process.env.GEMINI_API_KEY)('Gemini, for real', () => {
  it('reads the total off the test receipt', async () => {
    const bytes = new Uint8Array(await readFile('tests/fixtures/receipt.jpg'));
    const reader = createGeminiReader({ apiKey: process.env.GEMINI_API_KEY!, model: process.env.GEMINI_MODEL || undefined });
    expect(await reader.read({ bytes, contentType: 'image/jpeg' })).toMatchObject({ total: 27550, currency: 'MYR' });
  });
});
