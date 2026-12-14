import type { Client } from '@libsql/client';
import type { Migration } from './types';
import { columnExists } from './helpers';

// Adds device_pairings.last_polled_at (#110): when the device last polled
// POST /api/device/token and was answered, in milliseconds since the epoch,
// null until the first poll. collectDeviceToken() answers a poll that comes
// sooner than the pairing's interval after it with `slow_down` (RFC 8628),
// so a device that ignores `interval` cannot poll without bound.
//
// The column is nullable with no default, so existing pairings need no
// backfill. Older builds ignore it. The check before the ALTER lets `up` run
// again, and a concurrent add by another instance is tolerated.

export const pairingLastPoll: Migration = {
  version: 6,
  name: 'pairing last poll',

  async up(client: Client) {
    if (await columnExists(client, 'device_pairings', 'last_polled_at')) return;
    try {
      await client.execute(`ALTER TABLE device_pairings ADD COLUMN last_polled_at INTEGER`);
    } catch (err) {
      if (!(await columnExists(client, 'device_pairings', 'last_polled_at'))) throw err;
    }
  },
};
