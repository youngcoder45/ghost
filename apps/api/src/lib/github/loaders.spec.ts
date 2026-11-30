import DataLoader from 'dataloader';
import { describe, expect, it } from 'vitest';

import { loadFound } from './loaders.js';

describe('loadFound', () => {
  it('leaves out keys with no row', async () => {
    const loader = new DataLoader<string, string | null>(async (keys) =>
      keys.map((key) => (key === 'ghost' ? null : key.toUpperCase())),
    );
    await expect(loadFound(loader, ['a', 'ghost', 'b'])).resolves.toEqual([
      'A',
      'B',
    ]);
  });

  it('throws a failed load instead of reading it as missing', async () => {
    const loader = new DataLoader<string, string | null>(async (keys) =>
      keys.map((key) => (key === 'down' ? new Error('database down') : key)),
    );
    await expect(loadFound(loader, ['a', 'down'])).rejects.toThrow(
      'database down',
    );
  });
});
