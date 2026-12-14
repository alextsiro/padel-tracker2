import { describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import fast, { FAST_COST } from './fast-bcrypt';

describe('fast-bcrypt test helper', () => {
  it('hashes at the cheap cost whatever cost is asked for', async () => {
    const hash = await fast.hash('secret', 10);
    expect(bcrypt.getRounds(hash)).toBe(FAST_COST);
    expect(bcrypt.getRounds(fast.hashSync('secret', 12))).toBe(FAST_COST);
  });

  it('makes real bcrypt hashes that compare as usual', async () => {
    const hash = await fast.hash('secret', 10);
    expect(await bcrypt.compare('secret', hash)).toBe(true);
    expect(await bcrypt.compare('other', hash)).toBe(false);
  });
});
