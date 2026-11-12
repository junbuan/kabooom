import { z } from 'zod';

/** The name friends see: trimmed, 1 to 50 characters. */
export const displayNameSchema = z.string().trim().min(1, 'Enter a name.').max(50, 'Keep it to 50 characters or fewer.');
