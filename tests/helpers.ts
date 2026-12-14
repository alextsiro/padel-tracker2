import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Client } from '@libsql/client';
import { guestIdExpression, insertGuestStatement, lookupLegacyName } from '../lib/players';

/** Point the app at a fresh throwaway SQLite file and return an initialised client. */
export async function freshDb(): Promise<Client> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-test-'));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, 'test.db')}`;
  const { getDb } = await import('../lib/db');
  return getDb();
}

/**
 * Insert a match row directly. Without `createdAt` the column default
 * (`CURRENT_TIMESTAMP`, whole seconds) applies, so matches inserted by one
 * test may or may not share a second. Pass `createdAt` (`YYYY-MM-DD HH:MM:SS`)
 * when the result depends on the order of `created_at` (#154).
 */
export async function insertMatch(
  db: Client,
  names: [string, string, string, string],
  sets: [number, number],
  createdBy: number,
  createdAt?: string
): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
    args: [...names, ...sets, createdBy, createdAt ?? null],
  });
  return Number(res.lastInsertRowid);
}

/**
 * The schema in sqlite_master, normalised so that equal schemas compare
 * equal however they were reached: quotes, IF NOT EXISTS and whitespace are
 * dropped, and a table's column and constraint list is sorted, because
 * ALTER TABLE ADD COLUMN appends where CREATE TABLE might not.
 */
export async function schemaSnapshot(db: Client): Promise<string[]> {
  const res = await db.execute(`SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name`);
  return res.rows.map((r) => {
    let sql = r.sql === null ? '' : String(r.sql);
    sql = sql
      .replace(/["`]/g, '')
      .replace(/IF NOT EXISTS /gi, '')
      .replace(/\s+/g, ' ')
      .replace(/\s*([(),])\s*/g, '$1')
      .trim();
    if (r.type === 'table' && sql.includes('(')) {
      const head = sql.slice(0, sql.indexOf('('));
      const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'));
      const parts: string[] = [];
      let depth = 0;
      let current = '';
      for (const ch of body) {
        if (ch === ',' && depth === 0) {
          parts.push(current);
          current = '';
          continue;
        }
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        current += ch;
      }
      parts.push(current);
      sql = `${head}(${parts.sort().join(',')})`;
    }
    return `${r.type} ${r.name} on ${r.tbl_name}: ${sql}`;
  });
}

/**
 * Find a player without a guest owner by name, or create one: a guest shared
 * by name the way every guest was before #155 (and as the legacy backfill
 * still creates them). Tests use it to set up players for stats, where who
 * created the guest does not matter.
 */
export async function sharedPlayer(db: Client, name: string): Promise<{ id: number }> {
  const found = await lookupLegacyName(db, name);
  if ('player' in found) return { id: found.player.id };
  const id = guestIdExpression(found.guest);
  const [, selected] = await db.batch(
    [await insertGuestStatement(found.guest), { sql: `SELECT ${id.sql} AS id`, args: id.args }],
    'write'
  );
  return { id: Number(selected.rows[0].id) };
}
