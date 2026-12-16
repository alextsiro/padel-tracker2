import type { Migration } from './types';
import { initialSchema } from './001_initial_schema';
import { usernameKey } from './002_username_key';
import { devicePairing } from './003_device_pairing';
import { matchClientId } from './004_match_client_id';
import { devices } from './005_devices';
import { pairingLastPoll } from './006_pairing_last_poll';
import { guestOwner } from './007_guest_owner';
import { liveMatches } from './008_live_matches';

/**
 * Every schema migration, in version order. Add a new migration as the next
 * numbered file in this folder and append it here. Imports are static on
 * purpose: the Next.js build bundles server code, so the folder is never
 * read at runtime. Never edit or reorder a migration that has shipped.
 */
export const migrations: readonly Migration[] = [
  initialSchema,
  usernameKey,
  devicePairing,
  matchClientId,
  devices,
  pairingLastPoll,
  guestOwner,
  liveMatches,
];

export type { Migration } from './types';
export { runMigrations } from './runner';
