import { describe, it, expect, vi } from 'vitest';
import { createDb, withRetry, isConnectionError } from '../../src/lib/db/client';

const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
const sleep = vi.fn(async () => {});

describe('isConnectionError', () => {
  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P03', '08006', '08001'])('recognises %s', code =>
    expect(isConnectionError(Object.assign(new Error('x'), { code }))).toBe(true));
  it('recognises a dropped or timed-out connection by its message', () => {
    expect(isConnectionError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isConnectionError(new Error('timeout exceeded when trying to connect'))).toBe(true);
  });
  it('looks inside the wrapper Drizzle puts around database errors', () => {
    expect(isConnectionError(new Error('Failed query: select 1', { cause: refused }))).toBe(true);
    expect(isConnectionError(new Error('outer', { cause: new Error('Failed query', { cause: refused }) }))).toBe(true);
  });
  it('does not mistake a query error for one', () => {
    const duplicate = Object.assign(new Error('duplicate key'), { code: '23505' });
    expect(isConnectionError(duplicate)).toBe(false);
    expect(isConnectionError(new Error('Failed query', { cause: duplicate }))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
  });
});

describe('createDb', () => {
  // A sleeping Neon database drops idle connections; pg reports that as an 'error' event on the pool,
  // and an event nobody listens for would crash the server.
  it('survives an idle connection being dropped, and logs it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pool } = createDb('postgres://nobody:nothing@localhost:1/none');
    expect(() => pool.emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow();
    expect(logged).toHaveBeenCalledWith('Database connection dropped:', 'Connection terminated unexpectedly');
    logged.mockRestore();
    await pool.end();
  });
});

describe('withRetry', () => {
  it('returns at once when the first try works', async () => {
    const fn = vi.fn(async () => 'ok');
    expect(await withRetry(fn, { sleep })).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('waits half a second and tries once more after a connection error', async () => {
    const fn = vi.fn().mockRejectedValueOnce(refused).mockResolvedValue('ok');
    expect(await withRetry(fn, { sleep })).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenLastCalledWith(500);
  });
  it('gives up after the second failure', async () => {
    const fn = vi.fn().mockRejectedValue(refused);
    await expect(withRetry(fn, { sleep })).rejects.toBe(refused);
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('does not retry other errors', async () => {
    const boom = new Error('boom');
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withRetry(fn, { sleep })).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
