import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import type { Client } from '@libsql/client';

export type PlayerRef = {
  id: number;
  username: string;
  is_guest?: number | boolean;
};

export function normalizeUsername(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function guestEmailFor(username: string): string {
  const slug =
    username
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'player';
  return `guest+${slug}@players.local`;
}

export async function findUserByUsername(
  db: Client,
  username: string
): Promise<PlayerRef | null> {
  const name = normalizeUsername(username);
  if (!name) return null;

  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
          FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1`,
    args: [name],
  });

  if (rows.length === 0) return null;
  return {
    id: Number(rows[0].id),
    username: String(rows[0].username),
    is_guest: Number(rows[0].is_guest),
  };
}

export async function findUserById(
  db: Client,
  userId: number
): Promise<PlayerRef | null> {
  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE id = ?`,
    args: [userId],
  });
  if (rows.length === 0) return null;
  return {
    id: Number(rows[0].id),
    username: String(rows[0].username),
    is_guest: Number(rows[0].is_guest),
  };
}

/** Find existing user by case-insensitive username, or create a guest player. */
export async function findOrCreatePlayer(
  db: Client,
  username: string
): Promise<PlayerRef & { created: boolean }> {
  const name = normalizeUsername(username);
  if (!name || name.length < 2) {
    throw new Error('Player name must be at least 2 characters');
  }
  if (name.length > 40) {
    throw new Error('Player name must be at most 40 characters');
  }

  const existing = await findUserByUsername(db, name);
  if (existing) {
    return { ...existing, created: false };
  }

  const hashed = await bcrypt.hash(randomUUID(), 10);
  const email = guestEmailFor(name);

  try {
    const result = await db.execute({
      sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 1)`,
      args: [name, email, hashed],
    });
    return {
      id: Number(result.lastInsertRowid),
      username: name,
      is_guest: 1,
      created: true,
    };
  } catch {
    // Race or email collision — retry lookup
    const again = await findUserByUsername(db, name);
    if (again) return { ...again, created: false };

    const byEmail = await db.execute({
      sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE email = ?`,
      args: [email],
    });
    if (byEmail.rows.length > 0) {
      return {
        id: Number(byEmail.rows[0].id),
        username: String(byEmail.rows[0].username),
        is_guest: Number(byEmail.rows[0].is_guest),
        created: false,
      };
    }
    throw new Error(`Could not create player "${name}"`);
  }
}

export type PlayerInput =
  | { userId: number; username?: string }
  | { username: string; userId?: number };

/** Resolve a player slot to a concrete user row. Prefers userId when valid. */
export async function resolvePlayer(
  db: Client,
  input: PlayerInput | string | null | undefined
): Promise<PlayerRef> {
  if (input == null) {
    throw new Error('Player is required');
  }

  if (typeof input === 'string') {
    return findOrCreatePlayer(db, input);
  }

  if (typeof input.userId === 'number' && Number.isFinite(input.userId)) {
    const byId = await findUserById(db, input.userId);
    if (byId) return byId;
  }

  if (input.username) {
    return findOrCreatePlayer(db, input.username);
  }

  throw new Error('Player must include userId or username');
}

/** Escape LIKE wildcards so the term matches literally (use with ESCAPE '\'). */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function searchUsers(
  db: Client,
  query: string,
  limit = 20
): Promise<PlayerRef[]> {
  const q = normalizeUsername(query);
  const capped = Math.min(Math.max(limit, 1), 50);

  if (!q) {
    const { rows } = await db.execute({
      sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
            FROM users ORDER BY username COLLATE NOCASE ASC LIMIT ?`,
      args: [capped],
    });
    return rows.map((r) => ({
      id: Number(r.id),
      username: String(r.username),
      is_guest: Number(r.is_guest),
    }));
  }

  const escaped = escapeLike(q);
  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
          FROM users
          WHERE username LIKE ? ESCAPE '\\' COLLATE NOCASE
          ORDER BY
            CASE WHEN LOWER(username) = LOWER(?) THEN 0
                 WHEN LOWER(username) LIKE LOWER(?) ESCAPE '\\' THEN 1
                 ELSE 2 END,
            username COLLATE NOCASE ASC
          LIMIT ?`,
    args: [`%${escaped}%`, q, `${escaped}%`, capped],
  });

  return rows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    is_guest: Number(r.is_guest),
  }));
}
