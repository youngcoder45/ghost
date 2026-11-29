import { z } from 'zod';

import type { Blame } from './blame-file.js';

const SHA = z.string().regex(/^[0-9a-f]{40,64}$/);

const BLAME: z.ZodType<Blame> = z.object({
  ranges: z.array(
    z.object({
      sha: SHA,
      start: z.number().int().positive(),
      count: z.number().int().positive(),
    }),
  ),
  commits: z.array(
    z.object({
      sha: SHA,
      subject: z.string(),
      authorName: z.string(),
      authorEmail: z.string(),
      authoredAt: z.string(),
      previous: z.object({ sha: SHA, path: z.string() }).nullable(),
    }),
  ),
});

/** A blame as `JSON.stringify` stored it, or null for anything else, which a reader treats as never stored. */
export function decodeBlame(stored: string): Blame | null {
  try {
    return BLAME.safeParse(JSON.parse(stored)).data ?? null;
  } catch {
    return null;
  }
}
