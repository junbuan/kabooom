import { countUnread } from './activity';
import type { listPendingBills } from './bills/read';
import type { Db } from './db/client';
import type { SessionUser } from './session';
import { hasTodo, type listTodo } from './todo';

/** What the bell in the nav shows: a dot while something is waiting on the person, and how many notifications are new. */
export interface NavStatus { todo: boolean; unread: number }

/** What a page reads for itself that the bell needs too, so that neither is asked for twice. */
export interface AlreadyReading {
  /** The person's whole To do. */
  todo?: ReturnType<typeof listTodo>;
  /** The bills that aren't finished for them. */
  bills?: ReturnType<typeof listPendingBills>;
}

/**
 * Works out the bell. Every signed-in page draws it, so a page starts this beside its own questions and hands it to AppLayout, rather
 * than have it wait until the page has its answers. It never fails: a bell that can't be worked out is a quiet bell, never a page that
 * fails, and a page that turns out not to need it can leave it unread.
 */
export async function navStatus(db: Db, user: SessionUser, reading: AlreadyReading = {}): Promise<NavStatus> {
  // The bills are looked at last, or not at all. If reading them fails meanwhile, that is the page's to report: without this, Node takes
  // it for an error nobody is watching for, and stops the server.
  reading.bills?.catch(() => {});
  const [todo, unread] = await Promise.all([
    (reading.todo ? reading.todo.then(items => items.length > 0) : hasTodo(db, user, reading.bills)).catch(() => false),
    countUnread(db, user.id).catch(() => 0),
  ]);
  return { todo, unread };
}
