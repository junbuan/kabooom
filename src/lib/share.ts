/**
 * Words for sharing: what to paste into a chat. Kabooom sends nothing itself: a WhatsApp button is a link that opens WhatsApp with the
 * words ready, and the person chooses who gets them.
 */

/** The message that goes with an event's invite link: who, what, when, where, and the link. */
export function inviteMessage(input: { hostName: string; title: string; when: string; place: string; link: string }): string {
  const who = input.hostName.trim() === '' ? 'You are invited to' : `${input.hostName} invited you to`;
  return `${who} ${input.title} · ${input.when} · ${input.place}. Answer here: ${input.link}`;
}

/** A link that opens WhatsApp with `message` ready, to be sent to anyone the person picks (wa.me, which needs no number). */
export const whatsappLink = (message: string): string => `https://wa.me/?text=${encodeURIComponent(message)}`;
