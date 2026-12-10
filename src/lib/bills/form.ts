import { actionErrorMessage, PHOTO_REFUSED, SOMETHING_WRONG } from '../messages';

/** Turning a failed add or edit back into the form: what was typed, and where each message goes. */

export interface BillFormValues {
  description: string;
  total: string;
  splitMode: 'by_meal' | 'equal';
  payerParticipantId: string;
  /** The bill's currency code. */
  currency: string;
  /** The ringgit amount as typed; empty when the rate is to fill it in. */
  ringgit: string;
  /** The receipt's service charge and tax, in the bill's currency, as typed; empty for none. */
  service: string;
  tax: string;
}
type FieldName = 'description' | 'total' | 'photo' | 'splitMode' | 'currency' | 'ringgit' | 'service' | 'tax';

interface FailedAction {
  code: string;
  message: string;
  type?: string;
  fields?: Partial<Record<string, string[]>>;
}

const tooLarge = (error: FailedAction) => error.code === 'CONTENT_TOO_LARGE' || error.code === 'PAYLOAD_TOO_LARGE';

/** Whether the request's form can be read back. A body that was too big is left unread. */
export function canReread(error: FailedAction): boolean {
  return !tooLarge(error);
}

/** The values as sent, over `defaults`, so nothing typed is lost. */
export function sentValues(sent: FormData, defaults: BillFormValues): BillFormValues {
  const text = (name: string, fallback: string) => {
    const value = sent.get(name);
    return typeof value === 'string' ? value : fallback;
  };
  const mode = text('splitMode', defaults.splitMode);
  return {
    description: text('description', defaults.description),
    total: text('total', defaults.total),
    splitMode: mode === 'equal' ? 'equal' : 'by_meal',
    payerParticipantId: text('payerParticipantId', defaults.payerParticipantId),
    currency: text('currency', defaults.currency),
    ringgit: text('ringgit', defaults.ringgit),
    service: text('service', defaults.service),
    tax: text('tax', defaults.tax),
  };
}

/** Where each message goes: beside its field when it belongs to one, otherwise at the top of the form. */
export function placeErrors(error: FailedAction): { errors: Partial<Record<FieldName, string>>; formError?: string } {
  if (tooLarge(error)) return { errors: { photo: PHOTO_REFUSED } };
  if (error.type === 'AstroActionInputError') {
    const errors: Partial<Record<FieldName, string>> = {};
    for (const name of ['description', 'total', 'photo', 'splitMode', 'currency', 'ringgit', 'service', 'tax'] as const) errors[name] = error.fields?.[name]?.[0];
    const placed = Object.values(errors).some(Boolean);
    return placed ? { errors } : { errors, formError: SOMETHING_WRONG };
  }
  return { errors: {}, formError: actionErrorMessage(error) };
}
