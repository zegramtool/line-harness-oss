import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
export function sampleDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../packages/db/bootstrap.sql', import.meta.url), 'utf8'));
  function prepare(sql: string, values: unknown[] = []) {
    const stmt = sqlite.prepare(sql);
    return {
      bind: (...args: unknown[]) => prepare(sql, args),
      first: () => stmt.get(...values),
      all: () => ({ results: stmt.all(...values) }),
      run: () => stmt.run(...values),
    };
  }
  const db = {
    prepare,
    batch: (statements: ReturnType<typeof prepare>[]) => {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return { sqlite, db };
}
