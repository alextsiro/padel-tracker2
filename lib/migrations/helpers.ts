import type { Client } from '@libsql/client';

async function schemaObjectExists(client: Client, type: 'table' | 'index', name: string): Promise<boolean> {
  const res = await client.execute({
    sql: `SELECT name FROM sqlite_master WHERE type=? AND name=?`,
    args: [type, name],
  });
  return res.rows.length > 0;
}

export function tableExists(client: Client, table: string): Promise<boolean> {
  return schemaObjectExists(client, 'table', table);
}

export function indexExists(client: Client, index: string): Promise<boolean> {
  return schemaObjectExists(client, 'index', index);
}

/** `table` must be a trusted identifier: PRAGMA does not take parameters. */
export async function columnExists(client: Client, table: string, column: string): Promise<boolean> {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  return info.rows.some((r) => String(r.name) === column);
}
