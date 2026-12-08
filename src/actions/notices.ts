import { getDb } from '../lib/db/client';
import { siteUrl } from '../lib/env';
import { getMailer } from '../lib/mail/mailer';
import { deliverNotices, type Notice } from '../lib/notify';

/**
 * Emails what a rule said should be emailed (review #1), once the rule has finished and its change is saved. A rule that was
 * refused throws before this is reached, so a change that didn't happen is never announced. Never throws.
 */
export const sendNotices = (notices: readonly Notice[]) => deliverNotices({ db: getDb(), mailer: getMailer(), baseUrl: siteUrl() }, notices);
