import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Client } from '@libsql/client';

/** Point the app at a fresh throwaway SQLite file and return an initialised client. */
export async function freshDb(): Promise<Client> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-test-'));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, 'test.db')}`;
  const { getDb } = await import('../lib/db');
  return getDb();
}

export async function insertMatch(
  db: Client,
  names: [string, string, string, string],
  sets: [number, number],
  createdBy: number
): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [...names, ...sets, createdBy],
  });
  return Number(res.lastInsertRowid);
}
