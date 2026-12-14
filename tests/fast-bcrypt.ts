import bcrypt from 'bcryptjs';

/**
 * bcryptjs with every hash made at cost 4 instead of the requested cost.
 *
 * Creating a guest player hashes a random password at cost 10 (about 75 ms
 * of pure JavaScript) and registering hashes at cost 12 (about 300 ms), many
 * times that on a busy machine. Test files that create dozens of guests (the
 * stats tests) or register in parallel (the auth tests) load this module in
 * place of bcryptjs so they pass under load (#122):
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
