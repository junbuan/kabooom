import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Mailer, MailMessage } from './mailer';

export type CapturedMail = MailMessage & { sentAt: string };

let counter = 0;

/**
 * A mailer for development and tests: instead of sending, it writes each message to `dir` as a JSON file.
 * Files are named `<epoch ms>-<counter>.json`, so file-name order is send order.
 */
export function createCaptureMailer(dir: string): Mailer {
  return {
    kind: 'capture',
    async send(message) {
      await mkdir(dir, { recursive: true });
      const name = `${Date.now()}-${String(counter++).padStart(6, '0')}`;
      const captured: CapturedMail = { ...message, sentAt: new Date().toISOString() };
      // Written under another name first, so a reader never sees a half-written message.
      await writeFile(join(dir, `${name}.tmp`), JSON.stringify(captured, null, 2));
      await rename(join(dir, `${name}.tmp`), join(dir, `${name}.json`));
    },
  };
}

/** Every message captured in `dir`, oldest first. A folder that does not exist yet holds no messages. */
export async function readCaptured(dir: string): Promise<CapturedMail[]> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(names.map(async name => JSON.parse(await readFile(join(dir, name), 'utf8')) as CapturedMail));
}
