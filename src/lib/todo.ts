import type { EventTile } from './events';

/**
 * Activity's To do (spec §6.5): what's waiting on you, worked out live from how things stand. Each item names
 * the bill or event it's about; the page words it with `todoText` and offers its buttons.
 */

interface BillRef { billId: string; eventId: string; billDescription: string; eventTitle: string }

export type TodoItem =
  | { kind: 'invitation'; event: EventTile }
  | ({ kind: 'owe'; payerName: string; amountSen: number } & BillRef)
  | ({ kind: 'confirm'; personKey: string; name: string; amountSen: number } & BillRef)
  | ({ kind: 'approve'; personKey: string; name: string; mealSen: number } & BillRef)
  | ({ kind: 'enter_meal' } & BillRef)
  | ({ kind: 'close' } & BillRef)
  | { kind: 'vote'; eventId: string; eventTitle: string };
