import { getDb } from '../lib/db';

async function main() {
  const db = await getDb();
  const users = await db.execute('PRAGMA table_info(users)');
  const matches = await db.execute('PRAGMA table_info(matches)');
  const mp = await db.execute('PRAGMA table_info(match_players)');
  console.log('users:', users.rows.map((r) => r.name).join(', '));
  console.log('matches:', matches.rows.map((r) => r.name).join(', '));
  console.log('match_players:', mp.rows.map((r) => r.name).join(', '));
  const u = await db.execute('SELECT id, username, is_guest FROM users');
  console.log('rows:', u.rows);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
