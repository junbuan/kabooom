import { whenFields, type EventWhen } from './datetime';
import { SOMETHING_WRONG } from './messages';

/**
 * The event form's fields, shared by New event and Edit event (spec §6.4, §6.6). Nothing here imports
 * `astro:*`, so it can be unit-tested.
 */
export const EVENT_FIELDS = ['title', 'startDate', 'startTime', 'endDate', 'endTime', 'place', 'plan', 'answerBy'] as const;
export type EventFieldName = (typeof EVENT_FIELDS)[number];
export type EventFormValues = Record<EventFieldName, string>;
export type EventFormErrors = Partial<Record<EventFieldName, string>>;

export function emptyEventForm(): EventFormValues {
  return Object.fromEntries(EVENT_FIELDS.map(name => [name, ''])) as EventFormValues;
}

/** The form filled in from an event, for Edit event: saving it untouched changes nothing. */
export function eventFormValues(event: EventWhen & { title: string; place: string; plan: string; answerBy?: string | null }): EventFormValues {
  return { title: event.title, ...whenFields(event), place: event.place, plan: event.plan, answerBy: event.answerBy ?? '' };
}

/** What a refused form sent, so it comes back holding everything that was typed. */
export async function sentEventForm(request: Request): Promise<EventFormValues> {
  const sent = await request.clone().formData();
  const values = emptyEventForm();
  for (const name of EVENT_FIELDS) {
    const value = sent.get(name);
    if (typeof value === 'string') values[name] = value;
  }
  return values;
}

/**
 * Whether the "Members can share the invite link" box was ticked on a refused form, so it comes back as it was sent. The box sends
 * "yes" first when ticked, and a hidden "no" after it either way (see EventForm).
 */
export async function sentMembersCanInvite(request: Request): Promise<boolean> {
  return (await request.clone().formData()).get('membersCanInvite') === 'yes';
}

/**
 * What a failed event action says: a message beside each field that has one, or one message for the
 * whole form. A rule's own refusal (BAD_REQUEST) is written for people; anything else is "try again".
 */
export function eventFormErrors(error: { code: string; message: string; fields?: Record<string, string[] | undefined> }): { errors: EventFormErrors; formError?: string } {
  const errors: EventFormErrors = {};
  for (const name of EVENT_FIELDS) {
    const message = error.fields?.[name]?.[0];
    if (message) errors[name] = message;
  }
  if (Object.keys(errors).length > 0) return { errors };
  return { errors, formError: error.code === 'BAD_REQUEST' && !error.fields ? error.message : SOMETHING_WRONG };
}
