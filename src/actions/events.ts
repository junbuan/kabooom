import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { getDb } from '../lib/db/client';
import { requireEnv } from '../lib/env';
import { checkEvent, createEvent, deleteEvent, eventFields, eventInputSchema, joinEvent, updateEvent } from '../lib/events';
import { inviteByEmail, retryInvite, type InviteDeps } from '../lib/invites';
import { joinByLink, resetJoinLink } from '../lib/join-links';
import { getMailer } from '../lib/mail/mailer';
import { actorOf, runRule } from './errors';

const inviteDeps = (): InviteDeps => ({ db: getDb(), mailer: getMailer(), baseUrl: requireEnv('BETTER_AUTH_URL') });

/** An id from a hidden field. Real ids are 12 characters; anything odd is simply not found. */
const id = z.string().min(1).max(64);

export const events = {
  create: defineAction({
    accept: 'form',
    input: eventInputSchema,
    handler: (input, context) => runRule(() => createEvent(getDb(), actorOf(context), input)),
  }),
  update: defineAction({
    accept: 'form',
    input: eventFields.extend({ eventId: id }).superRefine(checkEvent()),
    handler: async ({ eventId, ...input }, context) => {
      await runRule(() => updateEvent(getDb(), actorOf(context), eventId, input));
    },
  }),
  invite: defineAction({
    accept: 'form',
    // Twenty of the longest possible addresses fit easily; the rule itself counts them.
    input: z.object({ eventId: id, addresses: z.string().max(10_000, 'Invite up to 20 people at a time.') }),
    handler: ({ eventId, addresses }, context) => runRule(() => inviteByEmail(inviteDeps(), actorOf(context), eventId, addresses)),
  }),
  retryInvite: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, participantId: id }),
    handler: async ({ eventId, participantId }, context) => {
      await runRule(() => retryInvite(inviteDeps(), actorOf(context), eventId, participantId));
    },
  }),
  join: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: async ({ eventId }, context) => {
      await runRule(() => joinEvent(getDb(), actorOf(context), eventId));
    },
  }),
  joinByLink: defineAction({
    accept: 'form',
    input: z.object({ token: z.string().min(1).max(200) }),
    handler: ({ token }, context) => runRule(() => joinByLink(getDb(), actorOf(context), token)),
  }),
  resetLink: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: async ({ eventId }, context) => {
      await runRule(() => resetJoinLink(getDb(), actorOf(context), eventId));
    },
  }),
  delete: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: async ({ eventId }, context) => {
      await runRule(() => deleteEvent(getDb(), actorOf(context), eventId));
    },
  }),
};
