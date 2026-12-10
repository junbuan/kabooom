import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { addDateOption, pickDate, removeDateOption, setCanMake } from '../lib/date-vote';
import { getDb } from '../lib/db/client';
import { siteUrl } from '../lib/env';
import { cancelEvent, checkEvent, createEvent, deleteEvent, eventFields, eventInputSchema, setAnswer, setMuted, updateEvent } from '../lib/events';
import { inviteByEmail, nudgeUnanswered, removeInvite, retryInvite, type InviteDeps } from '../lib/invites';
import { handOverOrganiser, leaveEvent, removeMember } from '../lib/membership';
import { joinByLink, resetJoinLink } from '../lib/join-links';
import { inviteSamePeople } from '../lib/plan-again';
import { setAlbumLink } from '../lib/album';
import { postUpdate } from '../lib/updates';
import { nudgeVoters } from '../lib/vote-nudge';
import { getMailer } from '../lib/mail/mailer';
import type { Notice } from '../lib/notify';
import { actorOf, runRule } from './errors';
import { id } from './fields';
import { sendNotices } from './notices';

const inviteDeps = (): InviteDeps => ({ db: getDb(), mailer: getMailer(), baseUrl: siteUrl() });
/** Going, Maybe or Can't go (spec §6.2). */
const answerField = z.enum(['going', 'maybe', 'declined']);
/** A date option's When fields, checked like the event's own (spec §6.3). An empty field arrives as undefined. */
const dateOptionInput = eventFields.pick({ startDate: true, startTime: true, endDate: true, endTime: true })
  .extend({ eventId: id }).superRefine(checkEvent());

export const events = {
  create: defineAction({
    accept: 'form',
    input: eventInputSchema,
    handler: async ({ fromEventId, inviteSame, ...input }, context) => {
      const actor = actorOf(context);
      const created = await runRule(() => createEvent(getDb(), actor, input));
      // Plan again, with "invite the same people" ticked: the event is made either way, and a refusal here (a limit, say)
      // leaves it to the organiser to invite from the event's own page.
      let invited = 0;
      if (inviteSame === 'yes' && fromEventId) {
        try {
          invited = await runRule(() => inviteSamePeople(inviteDeps(), actor, created.id, fromEventId));
        } catch (error) {
          console.error('Could not invite the people from the old event', error);
        }
      }
      return { id: created.id, invited };
    },
  }),
  update: defineAction({
    accept: 'form',
    // The "Members can share the invite link" box sends "yes" when ticked, and a hidden "no" after it either way, so a form
    // that leaves the field out changes nothing (a form's checkbox that is not ticked sends nothing at all).
    input: eventFields.extend({ eventId: id, membersCanInvite: z.enum(['yes', 'no']).optional() }).superRefine(checkEvent()),
    handler: async ({ eventId, membersCanInvite, ...input }, context) => {
      const outbox: Notice[] = [];
      const sharing = membersCanInvite === undefined ? undefined : membersCanInvite === 'yes';
      await runRule(() => updateEvent(getDb(), actorOf(context), eventId, { ...input, membersCanInvite: sharing }, new Date(), outbox));
      await sendNotices(outbox);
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
  nudge: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: ({ eventId }, context) => runRule(() => nudgeUnanswered(inviteDeps(), actorOf(context), eventId)),
  }),
  removeInvite: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, participantId: id }),
    handler: async ({ eventId, participantId }, context) => {
      await runRule(() => removeInvite(getDb(), actorOf(context), eventId, participantId));
    },
  }),
  answer: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, answer: answerField }),
    handler: async ({ eventId, answer }, context) => {
      await runRule(() => setAnswer(getDb(), actorOf(context), eventId, answer));
    },
  }),
  setAlbum: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, albumUrl: z.string().max(2_000, 'Keep the link to 500 characters or fewer.').optional() }),
    handler: ({ eventId, albumUrl }, context) => runRule(() => setAlbumLink(getDb(), actorOf(context), eventId, albumUrl ?? '')),
  }),
  nudgeVoters: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: ({ eventId }, context) => runRule(() => nudgeVoters(inviteDeps(), actorOf(context), eventId)),
  }),
  postUpdate: defineAction({
    accept: 'form',
    // The rule counts the characters and says how many are allowed; this only keeps a huge paste from being read at all.
    input: z.object({ eventId: id, body: z.string().max(5_000, 'Keep it to 1,000 characters or fewer.') }),
    handler: async ({ eventId, body }, context) => {
      const outbox: Notice[] = [];
      await runRule(() => postUpdate(getDb(), actorOf(context), eventId, body, new Date(), outbox));
      await sendNotices(outbox);
    },
  }),
  mute: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, muted: z.enum(['yes', 'no']) }),
    handler: ({ eventId, muted }, context) => runRule(() => setMuted(getDb(), actorOf(context), eventId, muted === 'yes')),
  }),
  addDateOption: defineAction({
    accept: 'form',
    input: dateOptionInput,
    handler: ({ eventId, startDate, startTime, endDate, endTime }, context) => runRule(() => addDateOption(getDb(), actorOf(context), eventId, {
      startDate: startDate ?? '', startTime: startTime ?? '', endDate: endDate ?? '', endTime: endTime ?? '',
    })),
  }),
  removeDateOption: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, optionId: id }),
    handler: async ({ eventId, optionId }, context) => {
      await runRule(() => removeDateOption(getDb(), actorOf(context), eventId, optionId));
    },
  }),
  canMake: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, optionId: id, canMake: z.enum(['yes', 'no']) }),
    handler: async ({ eventId, optionId, canMake }, context) => {
      await runRule(() => setCanMake(getDb(), actorOf(context), eventId, optionId, canMake === 'yes'));
    },
  }),
  pickDate: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, optionId: id }),
    handler: async ({ eventId, optionId }, context) => {
      const outbox: Notice[] = [];
      const picked = await runRule(() => pickDate(getDb(), actorOf(context), eventId, optionId, new Date(), outbox));
      await sendNotices(outbox);
      return picked;
    },
  }),
  joinByLink: defineAction({
    accept: 'form',
    input: z.object({ token: z.string().min(1).max(200), answer: answerField }),
    handler: ({ token, answer }, context) => runRule(() => joinByLink(getDb(), actorOf(context), token, answer)),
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
  cancel: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: async ({ eventId }, context) => {
      const outbox: Notice[] = [];
      await runRule(() => cancelEvent(getDb(), actorOf(context), eventId, new Date(), outbox));
      await sendNotices(outbox);
    },
  }),
  handOver: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, participantId: id }),
    handler: async ({ eventId, participantId }, context) => {
      const outbox: Notice[] = [];
      await runRule(() => handOverOrganiser(getDb(), actorOf(context), eventId, participantId, new Date(), outbox));
      await sendNotices(outbox);
    },
  }),
  leave: defineAction({
    accept: 'form',
    input: z.object({ eventId: id }),
    handler: async ({ eventId }, context) => {
      await runRule(() => leaveEvent(getDb(), actorOf(context), eventId));
    },
  }),
  removeMember: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, participantId: id }),
    handler: async ({ eventId, participantId }, context) => {
      await runRule(() => removeMember(getDb(), actorOf(context), eventId, participantId));
    },
  }),
};
