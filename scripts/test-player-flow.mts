/**
 * Integration test for player resolve + match aggregation.
 * Run: npm run test:players
 */
import bcrypt from 'bcryptjs';
import { mkdirSync, unlinkSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dbPath = join(__dirname, '..', 'data', 'test-padel.db');
mkdirSync(dirname(dbPath), { recursive: true });
if (existsSync(dbPath)) unlinkSync(dbPath);

process.env.TURSO_DATABASE_URL = `file:${dbPath}`;

const { getDb } = await import('../lib/db');
const { findOrCreatePlayer, searchUsers, resolvePlayer } = await import('../lib/players');
const { computeLeaderboard } = await import('../lib/stats');

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function main() {
  const db = await getDb();
  let passed = 0;

  // Seed a registered user
  const hash = await bcrypt.hash('password123', 10);
  const reg = await db.execute({
    sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
    args: ['Alex', 'alex@test.com', hash],
  });
  const alexId = Number(reg.lastInsertRowid);

  // Search finds Alex
  const found = await searchUsers(db, 'ale');
  assert(found.some((u) => u.id === alexId), 'search should find Alex');
  passed++;

  // Case-insensitive reuse — no duplicate
  const again = await findOrCreatePlayer(db, 'alex');
  assert(again.id === alexId && !again.created, 'alex (lowercase) should resolve to Alex');
  passed++;

  // Create new guest
  const bob = await findOrCreatePlayer(db, 'Bob');
  assert(bob.created && bob.id !== alexId, 'Bob should be created as new guest');
  const bobAgain = await findOrCreatePlayer(db, 'BOB');
  assert(bobAgain.id === bob.id && !bobAgain.created, 'BOB should reuse Bob guest');
  passed++;

  // Create Cara + Dana for a match
  const cara = await findOrCreatePlayer(db, 'Cara');
  const dana = await findOrCreatePlayer(db, 'Dana');

  // Duplicate players rejected at resolve uniqueness check (simulate match API)
  const four = [alexId, bob.id, cara.id, dana.id];
  assert(new Set(four).size === 4, 'four distinct players');
  passed++;

  const match = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: ['Alex', 'Bob', 'Cara', 'Dana', 2, 1, alexId],
  });
  const matchId = Number(match.lastInsertRowid);

  const links = [
    [alexId, 1, 1],
    [bob.id, 1, 2],
    [cara.id, 2, 1],
    [dana.id, 2, 2],
  ] as const;
  for (const [uid, team, pos] of links) {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [matchId, uid, team, pos],
    });
  }

  // Second match with Alex again — stats aggregate by user id
  const match2 = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: ['Alex', 'Cara', 'Bob', 'Dana', 0, 2, alexId],
  });
  const m2 = Number(match2.lastInsertRowid);
  for (const [uid, team, pos] of [
    [alexId, 1, 1],
    [cara.id, 1, 2],
    [bob.id, 2, 1],
    [dana.id, 2, 2],
  ] as const) {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [m2, uid, team, pos],
    });
  }

  const board = await computeLeaderboard(db);
  const alexStats = board.find((e) => e.user_id === alexId);
  assert(alexStats, 'Alex on leaderboard');
  assert(alexStats.matches_played === 2, `Alex should have 2 matches, got ${alexStats.matches_played}`);
  assert(alexStats.wins === 1 && alexStats.losses === 1, 'Alex 1W 1L');
  assert(alexStats.player_name === 'Alex', 'canonical username Alex');
  passed++;

  // Typo variant must NOT create second Alex row when resolving via API path
  const resolved = await resolvePlayer(db, { username: 'ALEX' });
  assert(resolved.id === alexId, 'resolve ALEX -> Alex id');
  passed++;

  // Guest email unique, is_guest flag
  const guestRow = await db.execute({
    sql: `SELECT is_guest, email FROM users WHERE id = ?`,
    args: [bob.id],
  });
  assert(Number(guestRow.rows[0].is_guest) === 1, 'Bob is guest');
  assert(String(guestRow.rows[0].email).includes('@players.local'), 'guest email domain');
  passed++;

  // Unique constraint: cannot link same user twice in one match
  let dupBlocked = false;
  try {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [matchId, alexId, 2, 1],
    });
  } catch {
    dupBlocked = true;
  }
  assert(dupBlocked, 'duplicate user_id in match should fail unique constraint');
  passed++;

  console.log(`\n✅ All ${passed} assertions passed`);
  console.log(`   Test DB: ${dbPath}`);
  console.log(`   Leaderboard top: ${board[0]?.player_name} (${board[0]?.points} pts)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
