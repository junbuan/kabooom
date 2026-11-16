import { z } from 'astro/zod';

/** An id from a hidden field. Real ids are 12 characters; anything odd is simply not found. */
export const id = z.string().min(1).max(64);

/** A chosen file's bytes. An empty file input still sends a file, with no bytes: that counts as none. */
export async function fileBytes(file: File | undefined): Promise<Uint8Array | null> {
  return file && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
}
