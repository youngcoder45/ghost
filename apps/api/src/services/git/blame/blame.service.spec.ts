import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BlobNotFoundError,
  FileNotBlameableError,
} from '../../../lib/repositories/repositories.errors.js';
import { BlameService } from './blame.service.js';

const REDIS_URL = process.env.TEST_REDIS_URL;

describe('BlameService', () => {
  let root: string;
  let gitDir: string;
  let commit: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-blame-service-'));
    gitDir = path.join(root, '.git');
    const env = { ...process.env };
    delete env.GIT_DIR;
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', env }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(root, 'a.txt'), 'a\nb\n');
    writeFileSync(path.join(root, 'image.bin'), Buffer.from([0, 1, 2]));
    writeFileSync(
      path.join(root, 'big.psd'),
      'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n',
    );
    git('add', '-A');
    git(
      '-c',
      'user.name=Ada',
      '-c',
      'user.email=ada@example.com',
      'commit',
      '-q',
      '-m',
      'first',
    );
    commit = git('rev-parse', 'HEAD');
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  describe.skipIf(!REDIS_URL)('with Redis', () => {
    let redis: Redis;
    let blame: BlameService;

    beforeAll(() => {
      redis = new Redis(REDIS_URL!);
      blame = new BlameService(redis);
    });

    afterAll(async () => {
      await redis?.quit();
    });

    it('stores what it computed under the commit and path', async () => {
      const result = await blame.blame({ gitDir, commit, path: 'a.txt' });

      expect(result.ranges).toEqual([{ sha: commit, start: 1, count: 2 }]);
      expect(JSON.parse((await redis.get(`blame:${commit}:a.txt`))!)).toEqual({
        ranges: result.ranges,
        commits: result.commits,
      });
      expect(await redis.ttl(`blame:${commit}:a.txt`)).toBeGreaterThan(0);
    });

    it('answers from the cache without running git', async () => {
      const sha = randomBytes(20).toString('hex');
      const cached = { ranges: [{ sha, start: 1, count: 1 }], commits: [] };
      await redis.set(`blame:${sha}:a.txt`, JSON.stringify(cached));

      expect(
        await blame.blame({
          gitDir: '/nonexistent',
          commit: sha,
          path: 'a.txt',
        }),
      ).toEqual({ path: 'a.txt', ...cached });
    });

    it('blames afresh over an entry that does not decode, and stores the answer', async () => {
      const key = `blame:${commit}:a.txt`;
      for (const junk of ['{}', 'not json']) {
        await redis.set(key, junk);

        const result = await blame.blame({ gitDir, commit, path: 'a.txt' });

        expect(result.ranges).toEqual([{ sha: commit, start: 1, count: 2 }]);
        expect(JSON.parse((await redis.get(key))!)).toEqual({
          ranges: result.ranges,
          commits: result.commits,
        });
      }
    });
  });

  it('blames from git when Redis cannot be reached', async () => {
    const down = new Redis('redis://127.0.0.1:1', {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
    });
    const blame = new BlameService(down);

    const result = await blame.blame({ gitDir, commit, path: 'a.txt' });

    expect(result.commits).toEqual([
      expect.objectContaining({ sha: commit, subject: 'first' }),
    ]);
    down.disconnect();
  });

  describe('without a cached answer', () => {
    const down = new Redis('redis://127.0.0.1:1', {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
    });
    const blame = new BlameService(down);
    afterAll(() => down.disconnect());

    it('answers with the path normalized', async () => {
      expect(
        await blame.blame({ gitDir, commit, path: '/a.txt' }),
      ).toMatchObject({ path: 'a.txt' });
    });

    it('refuses a missing file, a binary file and an LFS pointer', async () => {
      await expect(
        blame.blame({ gitDir, commit, path: 'missing.txt' }),
      ).rejects.toBeInstanceOf(BlobNotFoundError);
      await expect(
        blame.blame({ gitDir, commit, path: 'image.bin' }),
      ).rejects.toBeInstanceOf(FileNotBlameableError);
      await expect(
        blame.blame({ gitDir, commit, path: 'big.psd' }),
      ).rejects.toBeInstanceOf(FileNotBlameableError);
    });
  });
});
