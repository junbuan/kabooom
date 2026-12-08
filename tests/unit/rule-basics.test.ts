import { describe, it, expect } from 'vitest';
import { RuleError, validation, notFound, conflict, limitExceeded } from '../../src/lib/errors';
import { newId, newInviteToken, hashToken } from '../../src/lib/ids';
import { summariseInvites, summariseNudge } from '../../src/lib/invites';

describe('rule errors', () => {
  it('carry a kind, and a validation error leads with its first message', () => {
    const e = validation({ total: 'Enter the total, like 275.50.' });
    expect(e).toBeInstanceOf(RuleError);
    expect([e.kind, e.message, e.fields.total]).toEqual(['validation', 'Enter the total, like 275.50.', 'Enter the total, like 275.50.']);
    expect([notFound().kind, conflict('x').kind, limitExceeded('y').message]).toEqual(['not_found', 'conflict', 'y']);
  });
});

describe('ids', () => {
  it('are 12 base-62 characters and do not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, newId));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^[0-9A-Za-z]{12}$/);
  });
  it('invite tokens come with a hash that can be recomputed', () => {
    const { token, hash } = newInviteToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash);
  });
});

describe('summarising invitation outcomes', () => {
  it.each([
    [['invited', 'invalid'], '1 invited · 1 not a valid email'],
    [['invited', 'invited', 'already_invited', 'already_member', 'invalid', 'invalid', 'limit'], '2 invited · 1 already invited · 1 already in this event · 2 not valid emails · 1 over the limit'],
    [[], ''],
  ] as const)('%j reads %j', (results, text) => expect(summariseInvites([...results])).toBe(text));
});

describe('summariseNudge', () => {
  it.each([
    [{ sent: 0, waiting: 0 }, 'Nobody is waiting to answer.'],
    [{ sent: 0, waiting: 1 }, 'That invitation was sent less than 10 minutes ago. Try again a little later.'],
    [{ sent: 0, waiting: 3 }, 'All 3 invitations were sent less than 10 minutes ago. Try again a little later.'],
    [{ sent: 1, waiting: 0 }, 'Sent 1 invitation again.'],
    [{ sent: 4, waiting: 0 }, 'Sent 4 invitations again.'],
    [{ sent: 2, waiting: 1 }, 'Sent 2 invitations again. 1 more was sent less than 10 minutes ago, so it was left.'],
    [{ sent: 1, waiting: 2 }, 'Sent 1 invitation again. 2 more were sent less than 10 minutes ago, so they were left.'],
  ])('%j reads %j', (outcome, text) => expect(summariseNudge(outcome)).toBe(text));
});
