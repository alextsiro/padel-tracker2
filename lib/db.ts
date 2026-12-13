import { createClient, type Client } from '@libsql/client';
import { backfillMatchPlayers } from './stats';
import { DEFAULT_DATABASE_URL, ensureLocalDbDir } from './db-path';
import { migrations, runMigrations } from './migrations';

let _client: Client | null = null;
let _initPromise: Promise<void> | null = null;

function getClient(): Client {
  if (!_client) {
    const url = process.env.TURSO_DATABASE_URL ?? DEFAULT_DATABASE_URL;
    ensureLocalDbDir(url);
    _client = createClient({
      url,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  }
  return _client;
}

function ensureInit(): Promise<void> {
  if (!_initPromise) {
    const client = getClient();
    _initPromise = (async () => {
      // Schema changes live in lib/migrations; see lib/migrations/index.ts.
      await runMigrations(client, migrations);

      // Link any legacy free-text matches to user rows
      try {
        await backfillMatchPlayers(client);
      } catch (err) {
        console.error('match_players backfill failed:', err);
      }
    })().catch((err: unknown) => {
      // Do not cache the failure: the next getDb() call retries with a new
      // client. Close this one so retries do not leak connections. No caller
      // holds it, because getDb() only returns the client after init succeeds.
      _initPromise = null;
      if (_client === client) _client = null;
      client.close();
      throw err;
    });
  }
  return _initPromise;
}

export async function getDb(): Promise<Client> {
  await ensureInit();
  return getClient();
}
