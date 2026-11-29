import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { errorMessage } from '../../../lib/error-message.js';
import { type Blame, blameFile } from '../../../lib/git/blame/blame-file.js';
import { decodeBlame } from '../../../lib/git/blame/decode-blame.js';
import { isTextBlob, readBlob } from '../../../lib/git/blob/read-blob.js';
import { parseLfsPointer } from '../../../lib/git/lfs/lfs-pointer.js';
import { normalizeBlobPath } from '../../../lib/git/tree/tree-path.js';
import { REDIS } from '../../../lib/redis.js';
import {
  BlobNotFoundError,
  FileNotBlameableError,
} from '../../../lib/repositories/repositories.errors.js';

const TTL_SECONDS = 7 * 24 * 60 * 60;

/** Blame of a text file at a commit, for every transport, cached in Redis. A commit fixes the file and all of its history, so a cached answer is never stale. */
@Injectable()
export class BlameService {
  private readonly logger = new Logger(BlameService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** `path` as a caller supplied it; the answer carries it normalized. */
  async blame({
    gitDir,
    commit,
    path,
  }: {
    gitDir: string;
    commit: string;
    path: string;
  }): Promise<Blame & { path: string }> {
    const filePath = normalizeBlobPath(path);
    const key = `blame:${commit}:${filePath}`;

    // Redis being down slows blame down; it never fails it.
    const cached = await this.redis.get(key).catch((error: unknown) => {
      this.logger.warn(`Blame cache read failed: ${errorMessage(error)}`);
      return null;
    });
    // only a blameable file was ever stored, and a commit cannot change what its file was; an entry that does not decode is blamed afresh and overwritten
    const stored = cached && decodeBlame(cached);
    if (stored) return { path: filePath, ...stored };

    const blob = await readBlob({ gitDir, ref: commit, path: filePath });
    if (!blob) throw new BlobNotFoundError(filePath);
    if (!isTextBlob(blob.content) || parseLfsPointer(blob.content)) {
      throw new FileNotBlameableError(filePath);
    }

    const blame = await blameFile({ gitDir, commit, path: filePath });
    await this.redis
      .set(key, JSON.stringify(blame), 'EX', TTL_SECONDS)
      .catch((error: unknown) => {
        this.logger.warn(`Blame cache write failed: ${errorMessage(error)}`);
      });
    return { path: filePath, ...blame };
  }
}
