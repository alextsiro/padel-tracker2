import bcrypt from 'bcryptjs';

/**
 * bcryptjs with every hash made at cost 4 instead of the requested cost.
 *
 * Creating a guest player hashes a random password at cost 10, which takes
 * about 75 ms of pure JavaScript per guest and many times that on a busy
 * machine. Test files that create dozens of guests but never check a password
 * (the stats tests, #122) load this module in place of bcryptjs:
 *
 *   vi.mock('bcryptjs', () => import('../fast-bcrypt'));
 *
 * The hashes are still real bcrypt hashes, so `compare()` keeps working.
 */
export const FAST_COST = 4;

const fast: typeof bcrypt = {
  ...bcrypt,
  hash: ((password: string, _cost: number | string, ...rest: unknown[]) =>
    (bcrypt.hash as (...args: unknown[]) => unknown)(password, FAST_COST, ...rest)) as typeof bcrypt.hash,
  hashSync: (password: string) => bcrypt.hashSync(password, FAST_COST),
};

export default fast;
