import type { Client } from '@libsql/client';

export interface Migration {
  /** Position in the migration list: 1, 2, 3, ... with no gaps. */
  version: number;
  /** Short description, stored in schema_migrations. */
  name: string;
  /**
   * Applies the change. The version is recorded only after `up` resolves, so
   * `up` must be safe to run again after it failed part way through.
   */
  up(client: Client): Promise<void>;
  /**
   * Optional. Returns true when the database already has this migration's
   * result although it was never recorded, for databases created before
   * versioned migrations existed. The runner then records the version
   * without calling `up`.
   */
  isApplied?(client: Client): Promise<boolean>;
}
